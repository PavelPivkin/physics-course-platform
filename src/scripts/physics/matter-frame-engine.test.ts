import assert from "node:assert/strict";
import test from "node:test";
import { MatterFrameEngine } from "./matter-frame-engine.ts";
import type { BoardObject } from "./model.ts";

test("создаёт нерастяжимую связь для нити между телами", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 250, w: 600, h: 500 };
  const objects: BoardObject[] = [
    frame,
    { id: "a", kind: "ball", color: "#fff", x: 220, y: 250, r: 20, mass: 1, parentId: frame.id },
    { id: "b", kind: "ball", color: "#fff", x: 380, y: 250, r: 20, mass: 1, parentId: frame.id },
    { id: "rope", kind: "rope", color: "#fff", x1: 220, y1: 250, x2: 380, y2: 250, restLength: 160, sourceId: "a", targetId: "b", parentId: frame.id },
  ];

  const engine = new MatterFrameEngine(frame, objects, false);

  assert.equal(engine.constraintCount, 1);
});

test("не создаёт физическую связь для незакреплённой линии", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 250, w: 600, h: 500 };
  const rope: BoardObject = { id: "rope", kind: "rope", color: "#fff", x1: 220, y1: 250, x2: 380, y2: 250, parentId: frame.id };

  const engine = new MatterFrameEngine(frame, [frame, rope], false);

  assert.equal(engine.constraintCount, 0);
});

test("принимает физическую погрешность и позволяет менять её во время паузы", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 250, w: 600, h: 500 };
  const engine = new MatterFrameEngine(frame, [frame], false, 1e-3);

  assert.equal(engine.physicalEpsilon, 1e-3);
  engine.setEpsilon(1);
  assert.equal(engine.physicalEpsilon, 1);
  engine.setEpsilon(0);
  assert.equal(engine.physicalEpsilon, 1e-6);
});

test("передаёт контакту коэффициенты трения поверхности", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 250, w: 600, h: 500 };
  const objects: BoardObject[] = [
    frame,
    { id: "body", kind: "block", color: "#fff", x: 300, y: 220, w: 80, h: 50, mass: 1, parentId: frame.id },
    { id: "surface", kind: "surface", color: "#fff", x: 300, y: 250, w: 300, friction: 0.4, staticFriction: 0.6, parentId: frame.id },
  ];
  const engine = new MatterFrameEngine(frame, objects, true);

  const friction = engine.contactFrictionFor("body", "surface")!;
  assert.equal(friction.kinetic, 0.4);
  assert.ok(Math.abs(friction.static - 0.6) < 1e-12);
});

test("собирает тело, если его родитель — плоскость внутри фрейма", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 250, w: 600, h: 500 };
  const objects: BoardObject[] = [
    frame,
    { id: "surface", kind: "surface", color: "#fff", x: 300, y: 250, w: 300, friction: 0.4, staticFriction: 0.6, parentId: frame.id },
    { id: "body", kind: "block", color: "#fff", x: 300, y: 222, w: 80, h: 50, mass: 1, parentId: "surface" },
  ];
  const engine = new MatterFrameEngine(frame, objects, true);

  const friction = engine.contactFrictionFor("body", "surface")!;
  assert.equal(friction.kinetic, 0.4);
  assert.ok(engine.materialFor("body"));
});

test("применяет начальную скорость, упругость и сопротивление среды", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 250, w: 1000, h: 800 };
  const body: BoardObject = {
    id: "body",
    kind: "ball",
    color: "#fff",
    x: 300,
    y: 250,
    r: 20,
    mass: 1,
    restitution: 0.75,
    airResistance: 0.04,
    velocity: { x: 3, y: -2 },
    parentId: frame.id,
  };
  const engine = new MatterFrameEngine(frame, [frame, body], false);

  engine.sync();
  assert.ok(Math.abs((body.velocity?.x || 0) - 3) < 1e-9);
  assert.ok(Math.abs((body.velocity?.y || 0) + 2) < 1e-9);
  assert.equal(engine.materialFor("body")?.restitution, 0.75);
  assert.equal(engine.materialFor("body")?.airResistance, 0.04);

  engine.step(16);
  engine.sync();
  assert.ok(Math.hypot(body.velocity?.x || 0, body.velocity?.y || 0) < Math.hypot(3, -2));
});

test("калибрует гравитацию как 9,81 м/с²", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 300, w: 1000, h: 1000 };
  const body: BoardObject = { id: "body", kind: "ball", color: "#fff", x: 300, y: 300, r: 20, mass: 2, airResistance: 0, parentId: frame.id };
  const engine = new MatterFrameEngine(frame, [frame, body], true);

  engine.step(16);
  const telemetry = engine.motionTelemetry()[0];

  assert.ok(Math.abs(telemetry.acceleration.x) < 1e-9);
  assert.ok(Math.abs(telemetry.acceleration.y - 9.81) < 0.02, String(telemetry.acceleration.y));
  assert.ok(Math.abs(telemetry.resultantForce.y - 19.62) < 0.04, String(telemetry.resultantForce.y));
});

test("не учитывает нарисованную Fтяж второй раз при включённой гравитации", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 300, w: 1000, h: 1000 };
  const body: BoardObject = { id: "body", kind: "ball", color: "#fff", x: 300, y: 300, r: 20, mass: 2, airResistance: 0, parentId: frame.id };
  const gravityVector: BoardObject = { id: "gravity", kind: "vector", color: "#fff", label: "Fтяж", forceRole: "gravity", x1: 300, y1: 300, x2: 300, y2: 400, force: 100, parentId: body.id };
  const engine = new MatterFrameEngine(frame, [frame, body, gravityVector], true);

  engine.step(1000 / 60);

  assert.ok(Math.abs(engine.motionTelemetry()[0].acceleration.y - 9.81) < 0.02);
});

test("применяет нарисованную Fтяж как внешнюю силу при выключенной гравитации", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 300, w: 1000, h: 1000 };
  const body: BoardObject = { id: "body", kind: "ball", color: "#fff", x: 300, y: 300, r: 20, mass: 2, airResistance: 0, parentId: frame.id };
  const gravityVector: BoardObject = { id: "gravity", kind: "vector", color: "#fff", label: "Fтяж", forceRole: "gravity", x1: 300, y1: 300, x2: 300, y2: 400, force: 2, parentId: body.id };
  const engine = new MatterFrameEngine(frame, [frame, body, gravityVector], false);

  engine.step(1000 / 60);

  assert.ok(Math.abs(engine.motionTelemetry()[0].acceleration.y - 1) < 0.02);
});

test("переводит пользовательскую силу из Ньютонов без демонстрационного коэффициента", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 300, w: 1000, h: 1000 };
  const body: BoardObject = { id: "body", kind: "block", color: "#fff", x: 300, y: 300, w: 60, h: 40, mass: 2, airResistance: 0, parentId: frame.id };
  const force: BoardObject = { id: "force", kind: "vector", color: "#fff", x1: 300, y1: 300, x2: 400, y2: 300, force: 2, parentId: body.id };
  const engine = new MatterFrameEngine(frame, [frame, body, force], false);

  engine.step(16);
  const telemetry = engine.motionTelemetry()[0];

  assert.ok(Math.abs(telemetry.acceleration.x - 1) < 0.02, String(telemetry.acceleration.x));
  assert.ok(Math.abs(telemetry.resultantForce.x - 2) < 0.04, String(telemetry.resultantForce.x));
});

test("применяет закон Гука с жёсткостью в Н/м", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 300, w: 1000, h: 1000 };
  const body: BoardObject = { id: "body", kind: "block", color: "#fff", x: 364, y: 300, w: 40, h: 40, mass: 1, airResistance: 0, parentId: frame.id };
  const spring: BoardObject = { id: "spring", kind: "spring", color: "#fff", x1: 300, y1: 300, x2: 364, y2: 300, targetId: body.id, restLength: 32, stiffness: 10, parentId: frame.id };
  const engine = new MatterFrameEngine(frame, [frame, body, spring], false);

  engine.step(1000 / 60);
  const telemetry = engine.motionTelemetry()[0];

  assert.ok(Math.abs(telemetry.acceleration.x + 10) < 0.02, String(telemetry.acceleration.x));
  assert.ok(Math.abs(telemetry.resultantForce.x + 10) < 0.02, String(telemetry.resultantForce.x));
});

test("подавляет околонулевой шум телеметрии", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 300, w: 1000, h: 1000 };
  const body: BoardObject = { id: "body", kind: "block", color: "#fff", x: 300, y: 300, w: 60, h: 40, mass: 1, airResistance: 0, parentId: frame.id };
  const force: BoardObject = { id: "force", kind: "vector", color: "#fff", x1: 300, y1: 300, x2: 400, y2: 300, force: 0.01, parentId: body.id };
  const engine = new MatterFrameEngine(frame, [frame, body, force], false);

  engine.step(16);
  const telemetry = engine.motionTelemetry()[0];

  assert.deepEqual(telemetry.acceleration, { x: 0, y: 0 });
  assert.deepEqual(telemetry.resultantForce, { x: 0, y: 0 });
});

test("сглаживает резкую смену направления отображаемого ускорения", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 300, w: 1000, h: 1000 };
  const body: BoardObject = { id: "body", kind: "block", color: "#fff", x: 300, y: 300, w: 60, h: 40, mass: 1, airResistance: 0, parentId: frame.id };
  const force: BoardObject = { id: "force", kind: "vector", color: "#fff", x1: 300, y1: 300, x2: 400, y2: 300, force: 10, parentId: body.id };
  const engine = new MatterFrameEngine(frame, [frame, body, force], false);

  engine.step(16);
  assert.ok(engine.motionTelemetry()[0].acceleration.x > 9.9);
  force.x2 = 200;
  engine.step(16);

  assert.ok(engine.motionTelemetry()[0].acceleration.x > 0, "направление не должно мгновенно переворачиваться из-за одиночного импульса");
});

test("возвращает вычисленные реакцию опоры и трение как временные векторы", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 300, w: 600, h: 600 };
  const objects: BoardObject[] = [
    frame,
    { id: "body", kind: "block", color: "#fff", x: 300, y: 250, w: 80, h: 60, mass: 1, parentId: frame.id },
    { id: "surface", kind: "surface", color: "#fff", x: 300, y: 300, w: 400, friction: 0.35, staticFriction: 0.5, parentId: frame.id },
    { id: "push", kind: "vector", color: "#fff", x1: 300, y1: 250, x2: 400, y2: 250, force: 2, parentId: "body" },
  ];
  const engine = new MatterFrameEngine(frame, objects, true);

  for (let index = 0; index < 180; index += 1) engine.step(1000 / 60);
  const forces = engine.computedForces();
  const normal = forces.find((force) => force.kind === "normal");
  const friction = forces.find((force) => force.kind === "friction");

  assert.ok(normal && normal.direction.y < -0.9 && normal.magnitude > 0);
  assert.ok(friction && friction.direction.x < -0.9 && friction.magnitude > 0);
  assert.ok(Math.abs(normal.magnitude - 9.81) < 0.05, String(normal.magnitude));
  assert.ok(Math.abs(friction.magnitude - 2) < 0.05, String(friction.magnitude));
});

test("сохраняет общую длину нити, проведённой через неподвижный блок", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 300, w: 600, h: 600 };
  const restLength = Math.hypot(100, 120) * 2;
  const objects: BoardObject[] = [
    frame,
    { id: "pulley", kind: "pulley", color: "#fff", x: 300, y: 160, r: 40, parentId: frame.id },
    { id: "a", kind: "ball", color: "#fff", x: 200, y: 280, r: 20, mass: 1, parentId: frame.id },
    { id: "b", kind: "ball", color: "#fff", x: 400, y: 280, r: 20, mass: 1, parentId: frame.id },
    { id: "rope", kind: "rope", color: "#fff", x1: 200, y1: 280, x2: 400, y2: 280, restLength, sourceId: "a", targetId: "b", pulleyId: "pulley", parentId: frame.id },
  ];
  const engine = new MatterFrameEngine(frame, objects, true);

  for (let index = 0; index < 90; index += 1) engine.step(16);
  engine.sync();
  const a = objects.find((object) => object.id === "a")!;
  const b = objects.find((object) => object.id === "b")!;
  const routedLength = Math.hypot((a.x || 0) - 300, (a.y || 0) - 160) + Math.hypot((b.x || 0) - 300, (b.y || 0) - 160);

  assert.equal(engine.routedRopeCount, 1);
  assert.equal(engine.constraintCount, 0);
  assert.ok(routedLength <= restLength + 0.5, `${routedLength} > ${restLength}`);
});

test("удерживает подвижный блок двумя плечами одной нити", () => {
  const frame: BoardObject = { id: "frame", kind: "frame", color: "#fff", x: 300, y: 300, w: 700, h: 700 };
  const restLength = Math.hypot(120, 120) * 2;
  const objects: BoardObject[] = [
    frame,
    { id: "pulley", kind: "pulley", color: "#fff", x: 300, y: 260, r: 40, movable: true, mass: 1, parentId: frame.id },
    { id: "rope", kind: "rope", color: "#fff", x1: 180, y1: 140, x2: 420, y2: 140, restLength, pulleyId: "pulley", parentId: frame.id },
  ];
  const engine = new MatterFrameEngine(frame, objects, true);

  for (let index = 0; index < 90; index += 1) engine.step(16);
  engine.sync();
  const pulley = objects.find((object) => object.id === "pulley")!;
  const routedLength = Math.hypot((pulley.x || 0) - 180, (pulley.y || 0) - 140) + Math.hypot((pulley.x || 0) - 420, (pulley.y || 0) - 140);

  assert.equal(engine.routedRopeCount, 1);
  assert.ok(routedLength <= restLength + 0.5, `${routedLength} > ${restLength}`);
  assert.ok(Math.abs((pulley.x || 0) - 300) < 0.5);
});
