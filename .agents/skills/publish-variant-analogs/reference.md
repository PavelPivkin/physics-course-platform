# Поля аналога

Карточка `POST /api/bank/bulk`. Ответ в `payload` — с нуля, индексы вариантов с нуля.

```json
{
  "id": "a-cabin-pressure",
  "kind": "number",
  "revision": 1,
  "status": "published",
  "title": "Давление ящика на пол кабины",
  "statement": "Ящик массой 40 кг стоит на полу кабины. Кабина разгоняется вверх с ускорением 2 м/с². g = 10 Н/кг. С какой силой ящик давит на пол?",
  "explanation": "Опора больше веса на ma: N = m(g + a) = 480 Н.",
  "node": "",
  "sectionId": "mechanics",
  "topicIds": ["forces", "gravity"],
  "skillIds": ["forces.newton-second"],
  "tags": ["src:v29-21"],
  "level": 3,
  "ogeTask": 21,
  "source": { "type": "analog", "title": "Авторский аналог", "documentStatus": "src:v29-21" },
  "typicalErrors": ["Взять ускорение как N/m, не вычтя вес"],
  "inVariablePools": true,
  "payload": { "value": 480, "unit": "Н", "absTolerance": 0 }
}
```

`needsVisual` не ставить, если условие уже полное. Тогда тега `illustration-pending` нет и `inVariablePools` равен `true`. Значения поля: `graph` или `illustration`. Поле `visual` внутри `payload` не заполнять.

`sectionId`: механические `mechanics`, тепловые `thermal`, электромагнитные `electro`, квантовые `quantum`, язык физики `language`.

## Вид ответа

`single`: `{ "options": ["…", "…"], "answer": 0 }`

`multi`: `{ "options": ["…"], "answers": [0, 2] }`

`number`: `{ "value": 2, "unit": "м/с²", "absTolerance": 0 }`. Допуск `relTolerance` — доля от 0 до 1, не проценты.

`match`: слева и справа минимум по две позиции, у каждой левой есть пара.

```json
{
  "left": [{ "id": "A", "label": "Плотность" }, { "id": "B", "label": "Сила трения" }],
  "right": [{ "id": "1", "label": "Масса единицы объёма" }, { "id": "2", "label": "Против скольжения" }, { "id": "3", "label": "Лишний тезис" }],
  "answers": { "A": "1", "B": "2" }
}
```

`cloze`: в `parts` строки и объекты `{ "blank": "b1" }`. У пропуска 2–6 `choices`, верный входит в них и в `terms`.

```json
{
  "parts": ["Пока плита покоится, трение ", { "blank": "b1" }, " внешней силе."],
  "terms": [{ "id": "eq", "label": "равно" }, { "id": "gt", "label": "больше" }],
  "blanks": [{ "id": "b1", "correct": "eq", "choices": ["eq", "gt"] }]
}
```

`board`: `{ "answer": "480 Н", "solution": ["N − mg = ma", "N = m(g + a)"] }`. Рядом `sceneKind`: `"statement"`. Это короткие шаги на карточке. Разбор с подсказками и чертёж живут в сцене, не в `payload`.

## Сцена развёрнутого ответа

`PUT /api/bank/items/:id/scene`, тело `{ "baseRevision": <revision из GET /api/bank/items/:id после пакета>, "document": { ... } }`. Без `-X PUT` curl с телом шлёт `POST` и получает `404`. Ревизию из ответа `POST /api/bank/bulk` не брать: там только `{ ok, count, errors }`.

`document.format`: `"physics-canvas"`, `version`: `1`, `savedAt` — строка ISO. У каждого объекта свой `id` и известный `kind`. Координаты `x`, `y` — центры. Карточка выше шаблона, они не наезжают друг на друга.

```json
{
  "format": "physics-canvas",
  "version": 1,
  "savedAt": "2026-12-18T12:00:00.000Z",
  "objects": [
    {
      "id": "card",
      "kind": "task-card",
      "color": "#ffffff",
      "label": "Давление ящика на пол кабины",
      "text": "Ящик массой 40 кг стоит на полу кабины. Кабина разгоняется вверх с ускорением 2 м/с². g = 10 Н/кг. С какой силой ящик давит на пол?",
      "x": 760, "y": 40, "w": 1080, "h": 200
    },
    {
      "id": "solution",
      "kind": "solution-template",
      "color": "#ffffff",
      "label": "Решение задачи",
      "parentId": "card",
      "x": 760, "y": 520, "w": 1080, "h": 680,
      "solutionLayout": { "givenWidth": 270, "siWidth": 230, "siCollapsed": false, "givenHeight": 310, "answerHeight": 160 },
      "solution": {
        "mode": "guided",
        "siMode": "decimal",
        "diagramHeight": 0,
        "givenRows": [
          { "id": "m", "symbol": "m", "value": "", "unit": "" },
          { "id": "a", "symbol": "a", "value": "", "unit": "" }
        ],
        "findRows": [{ "id": "N", "symbol": "N" }],
        "siRows": [],
        "hints": [
          "Свяжите систему отсчёта с Землёй и направьте ось Oy вверх, по ускорению кабины.",
          "Ящик покоится относительно кабины, поэтому его ускорение равно ускорению кабины.",
          "На ящик действуют сила тяжести и сила нормальной реакции пола.",
          "Запишите второй закон Ньютона в проекции на Oy: N − mg = ma."
        ],
        "blocks": [
          { "id": "newton", "kind": "formula", "content": "N - mg = ma" },
          { "id": "answer-expr", "kind": "formula", "content": "N = m(g + a)" },
          { "id": "decoy", "kind": "formula", "content": "N = m(g - a)" }
        ],
        "solutionSteps": [
          { "id": "law", "prompt": "В проекции на ось Oy, направленную вверх:\n[[newton]]" },
          { "id": "solve", "prompt": "Отсюда сила давления ящика на пол:\n[[answer-expr]]" }
        ],
        "assembledBlockIds": [],
        "answer": { "value": "", "unit": "" },
        "expected": {
          "given": [
            { "symbol": "m", "value": "40", "unit": "кг", "siValue": 40, "siUnit": "кг" },
            { "symbol": "a", "value": "2", "unit": "м/с^2", "siValue": 2, "siUnit": "м/с^2" }
          ],
          "find": ["N"],
          "solutionBlockIds": ["newton", "answer-expr"],
          "answer": { "value": "480", "unit": "Н" }
        }
      }
    }
  ]
}
```

`solutionBlockIds` совпадает с порядком `[[id]]`. Блок `decoy` в пропусках не стоит. Если внутри шаблона есть схема модели, `diagramHeight` равен высоте её фрейма, обычно 250–400. У чертежа только на карточке `diagramHeight` равен `0`.

Схема модели добавляется объектами рядом, например фрейм `parentId`: `"solution"`, тело `block` или `ball` внутри фрейма, сила `vector` с `parentId` этого тела (`x1`, `y1` — на теле, `x2`, `y2` — конец стрелки, `label` — обозначение). Пружина: `kind` `"spring"`, `targetId` тела, `targetAnchor` одна из `left`, `right`, `top`, `bottom`. Чертёж условия к фрейму не привязывать: его `parentId` — карточка.

## Slug темы

Ближайший slug. Два slug, если без второго теряется смысл, как в карточке.

| Код | slug |
| --- | --- |
| 1.1–1.3 | `motion` |
| 1.4–1.5 | `accelerated-motion` |
| 1.6 | `circular-motion` |
| 1.7 | `density` |
| 1.8–1.11, 1.13 | `forces` |
| 1.12 | `friction` |
| 1.14 | `gravity` |
| 1.15–1.16 | `momentum` |
| 1.17–1.19 | `mechanical-energy` |
| 1.20 | `simple-machines` |
| 1.21–1.22 | `pressure` |
| 1.23 | `archimedes` |
| 1.24–1.26 | `oscillations` |
| 1.27–1.28 | `waves-sound` |
| 2.3 | `capillarity` |
| 2.4 | `thermal-expansion` |
| 2.5 | `thermal-equilibrium` |
| 2.6–2.9 | `thermal-processes` |
| 2.10, 2.11 | `phase-transitions-humidity-boiling` |
| 2.12 | `melting-crystallization` |
| 2.13–2.14 | `heat-engines` |
| 3.1–3.5 | `electrostatics` |
| 3.6–3.9 | `electric-circuit` |
| 3.7 | `resistance-and-circuits` |
| 3.10 | `electric-power` |
| 3.12–3.14 | `magnetic-field` |
| 3.15 | `electromagnetic-induction` |
| 3.19 | `electromagnetic-waves` |
| 3.21 | `light-reflection` |
| 3.22 | `refraction` |
| 3.23–3.25 | `light-and-lenses` |
| 4.1–4.2 | `radioactivity` |
| 4.3 | `atomic-nucleus` |
| 4.4–4.5 | `nuclear-reactions` |
| язык физики, приборы без своей темы | `physics-basics` |

Практическая работа 1.29 получает slug той величины, которую измеряют. Если кода нет в таблице — открыть в `src/data/catalog.ts` только блок с подходящим `slug`, не весь файл.
