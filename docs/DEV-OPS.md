# Выкладка API

Читать перед любой работой с сервером. Что ещё не сделано для запуска — в
[`NEXT_ITERATION_PLAN.md`](./NEXT_ITERATION_PLAN.md). Выбор машины — в
[`HOSTING.md`](./HOSTING.md). Здесь только то, что уже проверено на этой
машине.

Пароли, токены ботов и `DATABASE_URL` в этот файл не писать и в вывод команд
не печатать.

## Доступ

- Адрес `5.63.159.72`, пользователь `root`.
- Пароль лежит в `server/.env.ssh` (файл в `.gitignore`). В чат его не
  копировать. Вход: маленький `SSH_ASKPASS`, который читает `SSH_PASSWORD`,
  и `SSH_ASKPASS_REQUIRE=force`.
- Ключ `~/.ssh/id_ed25519` сервер не принимает. В `authorized_keys` его не
  добавлять, пока об этом не попросили.
- Для GitHub Actions лежит отдельный ключ выкладки. Им можно только запустить
  `/usr/local/sbin/physics-deploy`. Парольный вход `root` для ручной работы
  сохраняется.

## Машина

Ubuntu 26.04, одно ядро, 955 МБ памяти, диск около 8,6 ГБ. Без swap процессы
убивает нехватка памяти, поэтому есть `/swapfile` на 1 ГБ, строка уже в
`/etc/fstab`.

Публичного IPv6 нет. Node по умолчанию пробует AAAA и падает с
`ENETUNREACH`. У службы API стоит drop-in
`/etc/systemd/system/physics-api.service.d/ipv4.conf`:

```
[Service]
Environment=NODE_OPTIONS=--dns-result-order=ipv4first
```

Исходящий `api.telegram.org:443` с этой машины не открывается (таймаут на
`149.154.166.110`). `platform-api2.max.ru` открывается. Поэтому вебхук
Telegram записывается с компьютера, где Telegram доступен. Пока маршрут не
заработает, сервер не сможет отправить ответ бота (`sendMessage`).

`ufw` пропускает 22, 80 и 443, а для TURN ещё 3478 (UDP и TCP), 5349 (TCP и
UDP) и relay-диапазон 49152–49252 (UDP; для групповых досок его расширяет `scripts/coturn-tune` до 49152–49651). Порты 8787 и 8788 снаружи закрыты. Для
apt включён IPv4: `/etc/apt/apt.conf.d/99force-ipv4`.

Машина стоит за NAT: на интерфейсе `ens3` адрес `192.168.0.52`, публичный
`5.63.159.72` подставляется только на стороне провайдера. Поэтому в coturn
указан `external-ip=5.63.159.72/192.168.0.52`.

## Что запущено

| Что | Где |
| --- | --- |
| PostgreSQL 18.7, база и роль `physics` | только `127.0.0.1` |
| Node.js 24.24.0 | `/usr/local`, официальный архив, не пакет Ubuntu |
| Код | `/opt/physics`, владелец системный пользователь `physics` |
| API | `systemctl status physics-api`, `127.0.0.1:8788` |
| Комнаты и сигналинг доски | `systemctl status physics-signal`, порт 8787 |
| TURN/STUN | `systemctl status coturn`, `/etc/turnserver.conf`, порты 3478 и 5349 |
| nginx | `/etc/nginx/sites-available/api` |
| Сертификат | `/etc/letsencrypt/live/api.yasamreshu.online/` |

Служба API не работает от root. `NODE_EXTRA_CA_CERTS` указывает на
`/opt/physics/server/certs/russian_trusted_bundle.pem`: без сертификата
Минцифры MAX не отвечает.

Проверка снаружи, явно по IPv4:

```
curl -4 -fsS https://api.yasamreshu.online/api/health
```

Ожидается `{"ok":true,"dev":false}`.

## HTTPS

Сам по себе сертификат не появляется. Нужны запись `A` для
`api.yasamreshu.online` на IP машины и первый запуск:

```
certbot --nginx -d api.yasamreshu.online --non-interactive --agree-tos --redirect -m pivkin.pavel.11@yandex.ru
```

Дальше продление делает `certbot.timer`. Почта в этой команде нужна только
для писем Let's Encrypt об истечении.

Сейчас `api.yasamreshu.online` уже смотрит на `5.63.159.72`, сертификат
выпущен. Сайт собирается с корня `https://yasamreshu.online` без префикса
`/physics-course-platform`. В `ALLOWED_ORIGINS` на VPS стоят
`https://yasamreshu.online`, `https://www.yasamreshu.online` и на переход
`https://pavelpivkin.github.io`. `PUBLIC_SITE_URL=https://yasamreshu.online`.

## nginx

Один сервер на `api.yasamreshu.online`. `/` идёт на API, `/signal` на комнаты,
`/api/boards/live` — WebSocket того же API. Certbot дописывает `listen 443`
в этот же блок.

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name api.yasamreshu.online;

    location /signal {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 3600s;
    }

    location = /api/boards/live {
        proxy_pass http://127.0.0.1:8788;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 75s;
    }

    location / {
        proxy_pass http://127.0.0.1:8788;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 75s;
    }
}
```

## TURN для P2P-досок (coturn)

Без TURN WebRTC соединяет участников только напрямую; за NAT оператора или при
недоступном `stun.l.google.com` соединение отваливается по таймауту через 30 секунд.

- Пакет `coturn` из Ubuntu, конфиг `/etc/turnserver.conf` (права `640 root:turnserver`),
  режим `use-auth-secret`: постоянных паролей клиентам не выдаётся.
- Секрет лежит там же и в `/opt/physics/server/.env` как `BOARD_TURN_SECRET`. API
  по нему считает логин `<unix-время-окончания>:<id>` и пароль HMAC-SHA1 со сроком
  `BOARD_TURN_TTL_SECONDS` (6 часов). Секрет в чат и вывод команд не писать.
- В `.env` также `BOARD_STUN_URL` и `BOARD_TURN_URL` (списки через запятую):
  `turn:` по UDP и TCP на 3478 и `turns:` на 5349. Сменить секрет: заменить строку
  `static-auth-secret` и `BOARD_TURN_SECRET`, перезапустить `coturn` и `physics-api`.
- TLS-сертификат берётся у certbot. Копию для coturn в `/etc/coturn/certs` и
  перезапуск службы делает `/etc/letsencrypt/renewal-hooks/deploy/coturn.sh`.
- Квоты в конфиге: `total-quota=30`, `user-quota=6`, `max-bps=512000`,
  `bps-capacity=4000000`. Журнал — `grep turnserver /var/log/syslog`.
- **Групповые доски (голосовая сетка на 8).** У каждого участника до 7 соединений, и
  ретранслятор нужен только тем парам, где прямой путь не поднялся (клиент сначала
  идёт по STUN и берёт TURN лишь при втором перезапуске ICE). Расчёт на худший
  случай: 7 потоков по ~28 кбит/с, 8 человек, 2–3 группы одновременно. Под него
  служит `scripts/coturn-tune`: `user-quota=10`, `total-quota=150`, relay-порты
  `49152–49651/udp`, `bps-capacity=6000000`, `max-bps` прежний. Скрипт на VPS
  запускают вручную от root (`sudo bash coturn-tune`): он делает копию конфига,
  правит строки, открывает диапазон в `ufw`, перезапускает coturn и откатывает
  конфиг, если служба не поднялась. На проде скрипт **ещё не применён**:
  до этого группа из 3–4 человек работает, а при массовом ретрансляторе
  часть пар упрётся в квоту `user-quota=6` (в логе будет `allocation quota reached`).
  Проверка после применения: `turnadmin` не нужен, достаточно
  `grep -E "user-quota|total-quota|min-port|max-port" /etc/turnserver.conf` и
  `ufw status | grep 49152`.
- Ретранслятор не пускает в приватные подсети (`denied-peer-ip`), исключение —
  собственный адрес машины, иначе два участника через один TURN не увидят друг друга.

Проверка: `curl -4 -fsS https://api.yasamreshu.online/api/rtc/ice` отдаёт STUN и
TURN с временными логином и паролем. Сквозная проверка ретранслятора — два
`RTCPeerConnection` в одной вкладке с `iceTransportPolicy: 'relay'` и списком
оттуда: DataChannel должен открыться (проверено по UDP, 17.12.2026).

## Групповые доски (WebSocket `/api/boards/live?mode=group`)

Работают в процессе `physics-api`, комнаты — в памяти. Настройки в `/opt/physics/server/.env` (значения по умолчанию подходят для VPS 1 vCPU / ~1 ГБ, пример — `server/api/.env.example`):

| Переменная | По умолчанию | Смысл |
| --- | --- | --- |
| `BOARD_GROUP_LIVE` | `true` | `false` — аварийный выключатель: новые групповые входы отклоняются, парный режим остаётся |
| `BOARD_GROUP_MAX_ROOMS` | 6 | одновременных групповых комнат |
| `BOARD_GROUP_MAX_CONNECTIONS` | 40 | всего групповых соединений |
| `BOARD_GROUP_MAX_MEMBERS` | 8 | участников в комнате (2–16) |
| `BOARD_GROUP_LIMITS` | пусто | JSON с переопределением лимитов из `src/lib/boards/group-protocol.ts` |

Наблюдение: `GET /api/boards/live/stats` (сессия автора) показывает комнаты, участников, загрузку цикла событий, очередь записи в БД и память; в журнале `physics-api` — события открытия и закрытия комнат с причиной. Тревожные признаки: рост очереди записи или ожидания пула БД, занятость цикла событий выше 0,8 (сервер сам вдвое реже шлёт курсоры), `allocation quota reached` в журнале coturn. Перезапуск `physics-api` корректен: комнаты сохраняют документ, клиентам уходит код `4004`, они возвращаются с разбросом до 6 секунд и повторяют неподтверждённые правки. Нагрузочная проверка на самой машине: `npm run load:board-group -- --rooms 6 --members 8 --seconds 30` с тестовой базой (имя оканчивается на `_test`).

## Выкладка с GitHub

Сайт и API едут отдельно. Push в `main` по-прежнему собирает GitHub Pages.
API выкладывает workflow [`.github/workflows/deploy-api.yml`](../.github/workflows/deploy-api.yml),
и только если изменился runtime сервера: `server/`, `src/lib/`, `src/data/`,
`src/types/`, `src/scripts/physics/`, `package.json`, скрипты выкладки.
Правка `.astro`, компонента, стиля или `public/` API и сокеты не трогает.

На runner workflow берёт Node.js из `.nvmrc`, ставит зависимости через `npm ci`,
гоняет `npm run test:server` с Postgres и по SSH вызывает
`/usr/local/sbin/physics-deploy <sha>`. Скрипт на машине:

1. Не даёт двум выкладкам пересечься.
2. Делает `git fetch` и checkout нужного коммита в `/opt/physics`.
3. Не трогает `server/.env`.
4. Сверяет файлы процессов API и signal. Если runtime не менялся, рестарта нет.
5. При необходимости ставит только `fastify`, `@fastify/cors`, `pg` и `ws`.
6. Накатывает новые `server/api/migrations/*.sql` через `psql` и пишет имя
   в `schema_migrations`. Файлы `._*` пропускает.
7. Перезапускает `physics-api` и `physics-signal` и ждёт `/api/health`.
8. Если health не ответил, возвращает предыдущий код и перезапускает службы.
   Схему БД назад не откатывает.

Ручной запуск: GitHub → Actions → Deploy API to VPS → Run workflow.

Секреты репозитория: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`.
Ключ выкладки отдельный, в `authorized_keys` с `restrict` и
`command="/usr/local/sbin/physics-deploy"`. Личный ключ и пароль SSH в GitHub
не класть. Парольный вход для человека сохраняется.

`/opt/physics` — git-клон `main`. Владелец файлов по-прежнему `physics`.
Полный `npm ci` на VPS не запускать.

Если выкладка упала на SQL, смотреть лог workflow, чинить миграцию новым
файлом или вручную через `psql`, затем снова Run workflow. Код на предыдущий
коммит: на сервере `git -C /opt/physics checkout --force --detach <sha>` и
`systemctl restart physics-api physics-signal`.

## Аварийная выкладка архивом

Если GitHub или git на машине недоступны, можно снова положить код архивом.
Архив с macOS собирать так, иначе рядом с миграциями появляются файлы `._*`,
и `psql` записывает их как применённые миграции:

```
COPYFILE_DISABLE=1 tar -czf /tmp/physics-api.tgz --exclude='server/.env.ssh' package.json package-lock.json server src
```

Архив затирает весь `server/`, поэтому с него убирать и локальный `server/.env`:
добавьте `--exclude='server/.env'` (для точечной правки хватает `scp` нужных
файлов в `/opt/physics/server/api/` и `chown physics:physics`).

На сервере не затирать `/opt/physics/server/.env` целиком. Там уже продовые
значения: `BOT_MODE=webhook`, `DEV_BOTS=false`, `HOST=127.0.0.1`,
`ALLOWED_ORIGINS` с `https://pavelpivkin.github.io` и
`https://yasamreshu.online`. `PUBLIC_SITE_URL` пока указывает на GitHub Pages,
пока корень домена не переведён.

Полный `npm ci` или `npm install` по `package.json` на VPS не запускать:
на 1 ГБ памяти установка обрывает SSH. API хватает четырёх пакетов:

```
npm install --ignore-scripts --no-audit --no-fund --no-package-lock --no-save \
  fastify@5.12.8 @fastify/cors@11.4.3 pg@8.23.1 ws@8.18.3
```

После распаковки каталог снова отдать пользователю `physics` и перезапустить
`physics-api` и `physics-signal`.

## Назначение роли creator

Роль назначают существующему аккаунту по UUID пользователя или коду друга из
профиля. Телефон платформа не получает и не хранит: для входа используются
идентификаторы MAX / Telegram. По последним цифрам телефона найти аккаунт в
БД нельзя; сначала нужно установить его UUID или код друга.

На VPS установлен Node.js 24. Команда для продовой базы:

```bash
node --env-file=/opt/physics/server/.env /opt/physics/server/api/set-role.mjs 'UUID-или-код-друга' creator
```

Вместо `UUID-или-код-друга` подставляют проверенный идентификатор аккаунта.
В локальном проекте эквивалент — `npm run db:set-role -- 'UUID-или-код-друга' creator`,
но он подключается к базе из локального `server/.env`. Сам по себе такой запуск
не меняет прод. Скрипт обновляет `users.role`; после назначения нужно проверить
роль в продовой БД и обновить страницу сайта. Перезапуск API не требуется.

## Токен ai-creator

Служебный аккаунт `ai-creator` создаётся миграцией. У него нет входа через
бота. Вечный токен выпускают командой; сырое значение показывается один раз.
В git его не кладут. Локальная копия для модели — файл `.env.ai-creator` в
корне проекта (`PHYSICS_SESSION=…`); файл уже в `.gitignore`. В `server/.env`
токен не пишут.

Локально:

```bash
npm run db:issue-ai-token
npm run db:revoke-ai-token
```

На VPS:

```bash
node --env-file=/opt/physics/server/.env /opt/physics/server/api/ai-token.mjs issue
node --env-file=/opt/physics/server/.env /opt/physics/server/api/ai-token.mjs revoke --all
```

Токен передают как `Authorization: Bearer …`. Им можно читать и писать банк
(`/api/bank/*`) и тесты (`/api/tests/*`). Группы, домашка и профиль отвечают
отказом. После отзыва старый токен сразу получает 401. Перезапуск API не нужен.
Наполнение банка идёт через этот API, не прямой записью в PostgreSQL.

## Миграции

Обычный путь — CD: workflow сам накатывает новые `.sql` через `psql`.
Вручную файлы тоже накатывать через `psql -f` от роли `physics` и записывать
имя в `schema_migrations`. Пока строка с этим именем есть, старт API файл
повторно не выполняет. Старт API умеет применить файл сам: для PostgreSQL 18
несколько команд идут простым протоколом, имена `._*` пропускаются. На проде
лучше не полагаться на рестарт вместо выкладки: CD накатывает схему до
перезапуска служб.

## Вебхуки

API их сам не регистрирует. После HTTPS это два вызова. Секреты брать из
`server/.env`, в вывод не писать.

Telegram, `allowed_updates: ["message"]`, заголовок секрета
`X-Telegram-Bot-Api-Secret-Token`:

```
POST https://api.telegram.org/bot<token>/setWebhook
url=https://api.yasamreshu.online/webhooks/telegram
secret_token=<TELEGRAM_WEBHOOK_SECRET>
```

С этого VPS вызов не доходит. Делать его с машины, где `api.telegram.org`
открывается.

С 17.12.2026 Telegram не достучится и до VPS: `getWebhookInfo` показывает
`Connection timed out`, в логе nginx запросов от Telegram нет. Поэтому Telegram
в обе стороны идёт через ретранслятор `npm run tg:relay` на компьютере с
доступом к Telegram (сейчас Mac автора):

- входящие: снимает вебхук, забирает обновления `getUpdates` и пересылает их
  как есть на `/webhooks/telegram`;
- исходящие: на VPS в `.env` стоит `TELEGRAM_RELAY=true`, и `sendBotMessage`
  кладёт сообщения в таблицу `telegram_outbox`. Ретранслятор забирает их долгим
  опросом `GET /relay/telegram/outbox?wait=25`, шлёт `sendMessage` и
  подтверждает `POST /relay/telegram/outbox/ack`.

Оба эндпоинта и пересылка проверяют `TELEGRAM_WEBHOOK_SECRET` в заголовке
`X-Telegram-Bot-Api-Secret-Token`; локальный секрет совпадает с продовым.
Сообщения старше суток не выдаются, записи старше 7 дней удаляются.

Пока ретранслятор выключен, вход через Telegram не работает, а сообщения ждут
в очереди до суток. Вернуть прямой вебхук, когда маршрут заработает:
`npm run tg:relay -- --restore` и убрать `TELEGRAM_RELAY` на VPS. Локальный API
с `BOT_MODE=polling` одновременно с ретранслятором не запускать: они будут
забирать одни и те же обновления.

MAX, только `bot_started`, заголовок секрета `X-Max-Bot-Api-Secret`. Нужен
сертификат Минцифры:

```
POST https://platform-api2.max.ru/subscriptions
url=https://api.yasamreshu.online/webhooks/max
update_types=["bot_started"]
secret=<MAX_WEBHOOK_SECRET>
```

Подписка MAX уже создана. После `setWebhook` локальный `BOT_MODE=polling` сам
не опрашивает Telegram, чтобы не снять боевой вебхук.
