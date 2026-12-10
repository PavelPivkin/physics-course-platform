import Matter from "matter-js";
import { hasAncestor, type BoardObject, type BodyTelemetry, type ComputedForceVector, type Point } from "./model.ts";

const value = (input: number | undefined, fallback = 0) => Number.isFinite(input) ? input as number : fallback;
const coefficient = (input: number | undefined, fallback = 0) => Math.min(3, Math.max(0, value(input, fallback)));
const unitInterval = (input: number | undefined, fallback = 0) => Math.min(1, Math.max(0, value(input, fallback)));
export const PHYSICS_PIXELS_PER_METER = 32;
const MATTER_STEPS_PER_SECOND = 60;
export const EARTH_GRAVITY = 9.81;
export const MATTER_FORCE_PER_NEWTON = PHYSICS_PIXELS_PER_METER / 1_000_000;
const TELEMETRY_SMOOTHING_SECONDS = 0.18;
const VELOCITY_SHOW_THRESHOLD = 0.03;
const VELOCITY_HIDE_THRESHOLD = 0.015;
const ACCELERATION_SHOW_THRESHOLD = 0.15;
const ACCELERATION_HIDE_THRESHOLD = 0.07;

export class MatterFrameEngine {
  private readonly engine = Matter.Engine.create();
  private readonly bodies = new Map<string, Matter.Body>();
  private readonly lastPositions = new Map<string, { x: number; y: number }>();
  private readonly lastVelocities = new Map<string, Point>();
  private readonly springs: Array<{ target: Matter.Body; anchor: Matter.Vector; attachmentOffset: Matter.Vector; restLength: number; stiffness: number }> = [];
  private readonly routedRopes: Array<{
    source?: Matter.Body;
    target?: Matter.Body;
    sourcePoint: Matter.Vector;
    targetPoint: Matter.Vector;
    sourceOffset: Matter.Vector;
    targetOffset: Matter.Vector;
    pulleyPoint: Matter.Vector;
    pulleyBody?: Matter.Body;
    length: number;
  }> = [];
  private readonly frame: BoardObject;
  private readonly objects: BoardObject[];
  private readonly gravityEnabled: boolean;
  private epsilon: number;
  private contactForces: Array<Omit<ComputedForceVector, "origin">> = [];
  private bodyTelemetry: BodyTelemetry[] = [];
  private readonly filteredTelemetry = new Map<string, BodyTelemetry>();
  private readonly smoothedMotion = new Map<string, { velocity: Point; acceleration: Point }>();

  constructor(frame: BoardObject, objects: BoardObject[], gravity: boolean, epsilon = 1e-6) {
    this.frame = frame;
    this.objects = objects;
    this.gravityEnabled = gravity;
    this.epsilon = this.normalizeEpsilon(epsilon);
    this.engine.gravity.y = gravity ? 1 : 0;
    this.engine.gravity.scale = EARTH_GRAVITY * MATTER_FORCE_PER_NEWTON;
    this.buildWorld();
  }

  get constraintCount() {
    return Matter.Composite.allConstraints(this.engine.world).length;
  }

  get routedRopeCount() {
    return this.routedRopes.length;
  }

  get physicalEpsilon() {
    return this.epsilon;
  }

  setEpsilon(epsilon: number) {
    this.epsilon = this.normalizeEpsilon(epsilon);
  }

  materialFor(objectId: string) {
    const body = this.bodyForObject(objectId);
    return body ? { friction: body.friction, frictionStatic: body.frictionStatic, restitution: body.restitution, airResistance: body.frictionAir } : undefined;
  }

  contactFrictionFor(firstId: string, secondId: string) {
    const first = this.bodyForObject(firstId), second = this.bodyForObject(secondId);
    if (!first || !second) return undefined;
    const kinetic = Math.min(first.friction, second.friction);
    return { kinetic, static: kinetic * Math.max(first.frictionStatic, second.frictionStatic) };
  }

  computedForces(): ComputedForceVector[] {
    return this.contactForces.flatMap((force) => {
      const body = this.bodies.get(force.bodyId);
      return body ? [{ ...force, origin: { x: body.position.x, y: body.position.y } }] : [];
    });
  }

  motionTelemetry() {
    return this.bodyTelemetry;
  }

  private buildWorld() {
    const frameX = value(this.frame.x), frameY = value(this.frame.y), width = value(this.frame.w, 720), height = value(this.frame.h, 460);
    const surfaces = this.objects.filter((object) => object.kind === "surface" && this.inFrame(object));
    const dynamicFrictionCeiling = Math.max(0.25, ...surfaces.map((surface) => coefficient(surface.friction)));
    const walls = [
      Matter.Bodies.rectangle(frameX, frameY - height / 2, width, 20, { isStatic: true }),
      Matter.Bodies.rectangle(frameX, frameY + height / 2, width, 20, { isStatic: true }),
      Matter.Bodies.rectangle(frameX - width / 2, frameY, 20, height, { isStatic: true }),
      Matter.Bodies.rectangle(frameX + width / 2, frameY, 20, height, { isStatic: true }),
    ];
    Matter.Composite.add(this.engine.world, walls);

    for (const object of this.objects) {
      if (!this.inFrame(object)) continue;
      if (object.kind === "block" || object.kind === "ball" || (object.kind === "pulley" && object.movable)) {
        const options = {
          label: `board:${object.id}`,
          friction: dynamicFrictionCeiling,
          frictionStatic: 0.5,
          restitution: unitInterval(object.restitution, 0.15),
          frictionAir: unitInterval(object.airResistance, 0.01),
        };
        const body = object.kind === "ball" || object.kind === "pulley"
          ? Matter.Bodies.circle(value(object.x), value(object.y), value(object.r, 58), options)
          : Matter.Bodies.rectangle(value(object.x), value(object.y), value(object.w, 170), value(object.h, 105), options);
        if (object.kind === "block") Matter.Body.setAngle(body, value(object.angle) * Math.PI / 180);
        Matter.Body.setMass(body, Math.max(value(object.mass, 1), 0.1));
        Matter.Body.setVelocity(body, {
          x: value(object.velocity?.x) * PHYSICS_PIXELS_PER_METER / MATTER_STEPS_PER_SECOND,
          y: value(object.velocity?.y) * PHYSICS_PIXELS_PER_METER / MATTER_STEPS_PER_SECOND,
        });
        this.lastVelocities.set(object.id, { x: value(object.velocity?.x), y: value(object.velocity?.y) });
        this.bodies.set(object.id, body);
        this.lastPositions.set(object.id, { x: body.position.x, y: body.position.y });
        Matter.Composite.add(this.engine.world, body);
      }
      if (object.kind === "surface") {
        const kineticFriction = coefficient(object.friction);
        const staticFriction = Math.max(kineticFriction, coefficient(object.staticFriction, kineticFriction * 1.25));
        const surface = Matter.Bodies.rectangle(value(object.x), value(object.y), value(object.w, 330), 16, {
          label: `board:${object.id}`,
          isStatic: true,
          angle: value(object.angle) * Math.PI / 180,
          friction: kineticFriction,
          frictionStatic: kineticFriction > this.epsilon ? staticFriction / kineticFriction : 0,
        });
        Matter.Composite.add(this.engine.world, surface);
      }
    }

    for (const spring of this.objects.filter((object) => object.kind === "spring" && this.inFrame(object))) {
      const end = { x: value(spring.x2), y: value(spring.y2) };
      const target = (spring.targetId && this.bodies.get(spring.targetId)) || [...this.bodies.values()].sort((a, b) => Matter.Vector.magnitude(Matter.Vector.sub(a.position, end)) - Matter.Vector.magnitude(Matter.Vector.sub(b.position, end)))[0];
      if (!target || Matter.Vector.magnitude(Matter.Vector.sub(target.position, end)) > 100) continue;
      const anchor = { x: value(spring.x1), y: value(spring.y1) };
      const worldOffset = Matter.Vector.sub(end, target.position);
      const attachmentOffset = Matter.Vector.rotate(worldOffset, -target.angle);
      this.springs.push({
        target,
        anchor,
        attachmentOffset,
        restLength: Math.max(value(spring.restLength, Math.hypot(end.x - anchor.x, end.y - anchor.y)), 1),
        stiffness: Math.max(value(spring.stiffness, 20), 0),
      });
    }

    for (const rope of this.objects.filter((object) => object.kind === "rope" && this.inFrame(object))) {
      const source = rope.sourceId ? this.bodies.get(rope.sourceId) : undefined;
      const target = rope.targetId ? this.bodies.get(rope.targetId) : undefined;
      const sourcePoint = { x: value(rope.x1), y: value(rope.y1) };
      const targetPoint = { x: value(rope.x2), y: value(rope.y2) };
      const sourceOffset = source ? Matter.Vector.rotate(Matter.Vector.sub(sourcePoint, source.position), -source.angle) : { x: 0, y: 0 };
      const targetOffset = target ? Matter.Vector.rotate(Matter.Vector.sub(targetPoint, target.position), -target.angle) : { x: 0, y: 0 };
      const pulley = rope.pulleyId ? this.objects.find((object) => object.id === rope.pulleyId && object.kind === "pulley" && this.inFrame(object)) : undefined;
      const pulleyBody = pulley?.movable ? this.bodies.get(pulley.id) : undefined;
      if (pulley) {
        if (!source && !target && !pulleyBody) continue;
        this.routedRopes.push({
          source,
          target,
          sourcePoint,
          targetPoint,
          sourceOffset,
          targetOffset,
          pulleyPoint: { x: value(pulley.x), y: value(pulley.y) },
          pulleyBody,
          length: Math.max(value(rope.restLength, Math.hypot(value(rope.x1) - value(pulley.x), value(rope.y1) - value(pulley.y)) + Math.hypot(value(rope.x2) - value(pulley.x), value(rope.y2) - value(pulley.y))), 1),
        });
        continue;
      }
      if (!source && !target) continue;
      const constraint = Matter.Constraint.create({
        bodyA: source,
        pointA: source ? sourceOffset : sourcePoint,
        bodyB: target,
        pointB: target ? targetOffset : targetPoint,
        length: Math.max(value(rope.restLength, Math.hypot(value(rope.x2) - value(rope.x1), value(rope.y2) - value(rope.y1))), 1),
        stiffness: 0.98,
        damping: 0.08,
      });
      Matter.Composite.add(this.engine.world, constraint);
    }
  }

  step(deltaMs: number) {
    const stepMs = Math.min(deltaMs, 34);
    this.applySpringForces();
    for (const [id, body] of this.bodies) {
      for (const force of this.objects.filter((object) => object.kind === "vector" && object.parentId === id)) {
        if (this.gravityEnabled && force.forceRole === "gravity") continue;
        const dx = value(force.x2) - value(force.x1), dy = value(force.y2) - value(force.y1), length = Math.hypot(dx, dy);
        if (length <= this.epsilon) continue;
        const magnitude = Math.min(Math.max(value(force.force), 0), 1_000_000) * MATTER_FORCE_PER_NEWTON;
        Matter.Body.applyForce(body, body.position, { x: dx / length * magnitude, y: dy / length * magnitude });
      }
    }
    Matter.Engine.update(this.engine, stepMs);
    this.captureContactForces(stepMs / 1000);
    this.enforceRoutedRopes();
    this.updateTelemetry(stepMs / 1000);
  }

  private applySpringForces() {
    for (const spring of this.springs) {
      const attachment = Matter.Vector.add(spring.target.position, Matter.Vector.rotate(spring.attachmentOffset, spring.target.angle));
      const delta = Matter.Vector.sub(attachment, spring.anchor);
      const length = Matter.Vector.magnitude(delta);
      if (length <= this.epsilon) continue;
      const extensionMeters = (length - spring.restLength) / PHYSICS_PIXELS_PER_METER;
      const forceNewtons = -spring.stiffness * extensionMeters;
      const forceScale = forceNewtons * MATTER_FORCE_PER_NEWTON / length;
      Matter.Body.applyForce(spring.target, attachment, Matter.Vector.mult(delta, forceScale));
    }
  }

  private updateTelemetry(deltaSeconds: number) {
    this.bodyTelemetry = [];
    if (deltaSeconds <= 0) return;
    for (const [id, body] of this.bodies) {
      const velocity = this.velocityInMetersPerSecond(body);
      const previous = this.lastVelocities.get(id) || velocity;
      const acceleration = { x: (velocity.x - previous.x) / deltaSeconds, y: (velocity.y - previous.y) / deltaSeconds };
      const mass = Number.isFinite(body.mass) ? body.mass : 0;
      const filtered = this.filteredTelemetry.get(id);
      const smoothed = this.smoothedMotion.get(id);
      const alpha = smoothed ? 1 - Math.exp(-deltaSeconds / TELEMETRY_SMOOTHING_SECONDS) : 1;
      const nextSmoothed = {
        velocity: this.smoothPoint(smoothed?.velocity, velocity, alpha),
        acceleration: this.smoothPoint(smoothed?.acceleration, acceleration, alpha),
      };
      this.smoothedMotion.set(id, nextSmoothed);
      const smoothVelocity = this.stabilizeVector(
        nextSmoothed.velocity,
        filtered?.velocity,
        VELOCITY_SHOW_THRESHOLD,
        VELOCITY_HIDE_THRESHOLD,
      );
      const smoothAcceleration = this.stabilizeVector(
        nextSmoothed.acceleration,
        filtered?.acceleration,
        ACCELERATION_SHOW_THRESHOLD,
        ACCELERATION_HIDE_THRESHOLD,
      );
      const telemetry = {
        bodyId: id,
        origin: { x: body.position.x, y: body.position.y },
        velocity: smoothVelocity,
        acceleration: smoothAcceleration,
        resultantForce: { x: smoothAcceleration.x * mass, y: smoothAcceleration.y * mass },
      };
      this.filteredTelemetry.set(id, telemetry);
      this.bodyTelemetry.push(telemetry);
      this.lastVelocities.set(id, velocity);
    }
  }

  private smoothPoint(previous: Point | undefined, current: Point, alpha: number): Point {
    if (!previous) return current;
    return {
      x: previous.x + (current.x - previous.x) * alpha,
      y: previous.y + (current.y - previous.y) * alpha,
    };
  }

  private stabilizeVector(current: Point, previous: Point | undefined, showThreshold: number, hideThreshold: number): Point {
    const wasVisible = previous ? Math.hypot(previous.x, previous.y) > 0 : false;
    const threshold = wasVisible ? hideThreshold : showThreshold;
    return Math.hypot(current.x, current.y) < threshold ? { x: 0, y: 0 } : current;
  }

  private captureContactForces(deltaSeconds: number) {
    const pairs = (this.engine.pairs as { list?: Array<Matter.Pair & { contactCount?: number }> }).list || [];
    const next: Array<Omit<ComputedForceVector, "origin">> = [];
    const impulseToNewtons = deltaSeconds > 0 ? MATTER_STEPS_PER_SECOND / PHYSICS_PIXELS_PER_METER / deltaSeconds : 0;
    for (const pair of pairs) {
      if (!pair.isActive || pair.isSensor) continue;
      const first = this.objectForBody(pair.collision.parentA), second = this.objectForBody(pair.collision.parentB);
      const firstIsSurface = first?.kind === "surface", secondIsSurface = second?.kind === "surface";
      if (firstIsSurface === secondIsSurface) continue;
      const bodyObject = firstIsSurface ? second : first;
      const body = firstIsSurface ? pair.collision.parentB : pair.collision.parentA;
      if (!bodyObject || !this.bodies.has(bodyObject.id)) continue;
      const contacts = pair.contacts.slice(0, pair.contactCount ?? pair.contacts.length);
      const normalMagnitude = contacts.reduce((sum, contact) => sum + Math.abs(contact.normalImpulse), 0);
      const tangentImpulse = contacts.reduce((sum, contact) => sum + contact.tangentImpulse, 0);
      const normalForce = normalMagnitude * impulseToNewtons;
      const frictionForce = Math.abs(tangentImpulse) * impulseToNewtons;
      const bodyIsFirst = body === pair.collision.parentA;
      if (normalForce > this.epsilon) {
        const sign = bodyIsFirst ? 1 : -1;
        next.push({ bodyId: bodyObject.id, kind: "normal", direction: { x: pair.collision.normal.x * sign, y: pair.collision.normal.y * sign }, magnitude: normalForce });
      }
      if (frictionForce > this.epsilon) {
        const sign = bodyIsFirst ? -Math.sign(tangentImpulse) : Math.sign(tangentImpulse);
        next.push({ bodyId: bodyObject.id, kind: "friction", direction: { x: pair.collision.tangent.x * sign, y: pair.collision.tangent.y * sign }, magnitude: frictionForce });
      }
    }
    this.contactForces = next;
  }

  private enforceRoutedRopes() {
    for (const rope of this.routedRopes) {
      const sourcePosition = rope.source ? Matter.Vector.add(rope.source.position, Matter.Vector.rotate(rope.sourceOffset, rope.source.angle)) : rope.sourcePoint;
      const targetPosition = rope.target ? Matter.Vector.add(rope.target.position, Matter.Vector.rotate(rope.targetOffset, rope.target.angle)) : rope.targetPoint;
      const pulleyPosition = rope.pulleyBody?.position || rope.pulleyPoint;
      const sourceDelta = Matter.Vector.sub(sourcePosition, pulleyPosition);
      const targetDelta = Matter.Vector.sub(targetPosition, pulleyPosition);
      const sourceDistance = Matter.Vector.magnitude(sourceDelta);
      const targetDistance = Matter.Vector.magnitude(targetDelta);
      const totalDistance = sourceDistance + targetDistance;
      const sourceDirection = sourceDistance > this.epsilon ? Matter.Vector.mult(sourceDelta, 1 / sourceDistance) : { x: 0, y: 0 };
      const targetDirection = targetDistance > this.epsilon ? Matter.Vector.mult(targetDelta, 1 / targetDistance) : { x: 0, y: 0 };
      const sourceWeight = rope.source?.inverseMass || 0;
      const targetWeight = rope.target?.inverseMass || 0;
      const pulleyWeight = rope.pulleyBody?.inverseMass || 0;
      const pulleyGradient = Matter.Vector.mult(Matter.Vector.add(sourceDirection, targetDirection), -1);
      const denominator = sourceWeight * Matter.Vector.magnitudeSquared(sourceDirection)
        + targetWeight * Matter.Vector.magnitudeSquared(targetDirection)
        + pulleyWeight * Matter.Vector.magnitudeSquared(pulleyGradient);
      if (denominator <= this.epsilon) continue;

      const excess = totalDistance - rope.length;
      if (excess > this.epsilon) {
        const correction = excess / denominator;
        if (rope.source) Matter.Body.setPosition(rope.source, Matter.Vector.sub(rope.source.position, Matter.Vector.mult(sourceDirection, correction * sourceWeight)));
        if (rope.target) Matter.Body.setPosition(rope.target, Matter.Vector.sub(rope.target.position, Matter.Vector.mult(targetDirection, correction * targetWeight)));
        if (rope.pulleyBody) Matter.Body.setPosition(rope.pulleyBody, Matter.Vector.sub(rope.pulleyBody.position, Matter.Vector.mult(pulleyGradient, correction * pulleyWeight)));
      }

      if (totalDistance < rope.length - this.epsilon) continue;
      const outwardSpeed = (rope.source ? Matter.Vector.dot(rope.source.velocity, sourceDirection) : 0)
        + (rope.target ? Matter.Vector.dot(rope.target.velocity, targetDirection) : 0)
        + (rope.pulleyBody ? Matter.Vector.dot(rope.pulleyBody.velocity, pulleyGradient) : 0);
      if (outwardSpeed <= this.epsilon) continue;
      const velocityCorrection = outwardSpeed / denominator;
      if (rope.source) Matter.Body.setVelocity(rope.source, Matter.Vector.sub(rope.source.velocity, Matter.Vector.mult(sourceDirection, velocityCorrection * sourceWeight)));
      if (rope.target) Matter.Body.setVelocity(rope.target, Matter.Vector.sub(rope.target.velocity, Matter.Vector.mult(targetDirection, velocityCorrection * targetWeight)));
      if (rope.pulleyBody) Matter.Body.setVelocity(rope.pulleyBody, Matter.Vector.sub(rope.pulleyBody.velocity, Matter.Vector.mult(pulleyGradient, velocityCorrection * pulleyWeight)));
    }
  }

  private normalizeEpsilon(epsilon: number) {
    return Number.isFinite(epsilon) && epsilon > 0 ? epsilon : 1e-6;
  }

  private bodyForObject(objectId: string) {
    return Matter.Composite.allBodies(this.engine.world).find((candidate) => candidate.label === `board:${objectId}`);
  }

  private inFrame(object: BoardObject) {
    return hasAncestor(this.objects, object, this.frame.id);
  }

  private objectForBody(body: Matter.Body) {
    const id = body.label.startsWith("board:") ? body.label.slice(6) : "";
    return id ? this.objects.find((object) => object.id === id) : undefined;
  }

  private velocityInMetersPerSecond(body: Matter.Body) {
    const velocity = Matter.Body.getVelocity(body);
    return {
      x: velocity.x * MATTER_STEPS_PER_SECOND / PHYSICS_PIXELS_PER_METER,
      y: velocity.y * MATTER_STEPS_PER_SECOND / PHYSICS_PIXELS_PER_METER,
    };
  }

  sync() {
    const moved: Array<{ object: BoardObject; dx: number; dy: number }> = [];
    for (const object of this.objects) {
      const body = this.bodies.get(object.id);
      if (!body) continue;
      const previous = this.lastPositions.get(object.id) || body.position;
      const dx = body.position.x - previous.x, dy = body.position.y - previous.y;
      object.x = body.position.x;
      object.y = body.position.y;
      if (object.kind === "block") object.angle = body.angle * 180 / Math.PI;
      object.velocity = this.velocityInMetersPerSecond(body);
      this.lastPositions.set(object.id, { x: body.position.x, y: body.position.y });
      moved.push({ object, dx, dy });
    }
    return moved;
  }
}
