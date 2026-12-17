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

`board`: `{ "answer": "480 Н", "solution": ["N − mg = ma", "N = m(g + a)"] }`. Рядом `sceneKind`: `"statement"`.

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
