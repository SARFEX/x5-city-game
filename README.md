# Выручаем - Герои добрых дел

Мобильная браузерная 2D-игра на Phaser 4, Vite и TypeScript. В текущей сборке можно выбрать остановку на карте, увидеть маршрут и время прибытия и проехать по городу от склада X5.

## Запуск

Используйте Node.js 26.14.0 LTS и npm 11.21.3. Версия Node.js для CI указана в `.node-version`, допустимые версии инструментов — в `package.json`.

```sh
npm ci
npm run dev
```

Для запуска с телефона в той же сети используйте `npm run dev -- --host` и откройте сетевой адрес из вывода Vite.

## Первый проезд

Карта открывается у склада, а в поле «Куда едем» выбран Павел Ильич. Нажмите «Поехать», чтобы увидеть проезд за зданием и остановку во дворе. Адрес можно изменить через меню или метку на карте. Перетащите карту для обзора, используйте колесо, щипок или кнопки масштаба. Кнопка «К машине» возвращает камеру к её позиции. В режиме разработки переключатель «Дороги» показывает граф поверх карты.

Проезд и превью используют один результат маршрутизации. Игровое время меняется по прибытии, в том числе при пропуске проезда. [Источники карты и спрайтов](src/city/assets/README.md).

## Проверки

```sh
npm run check
npm run build
npx --no-install playwright install chromium
npm run test:e2e
```

`check` проверяет форматирование и линтинг через Biome, затем запускает `tsc --noEmit`. Playwright проверяет маршрутизатор и запускает Vite Preview для сборки из `dist`. Браузерные проверки покрывают выбор маршрута, прибытие и пропуск проезда в мобильном Chromium. Для ручной проверки сборки используйте `npm run preview` после `npm run build`.

## Обновление инструментов

После обновления Phaser синхронизируйте skills и замените `licenses/phaser.txt` копией `node_modules/phaser/LICENSE.md`.

```sh
npm install --save-exact phaser@4
npx --yes skills@latest sync --include phaser --agent codex --copy --yes
```

После обновления OpenSpec обновите инструкции проекта и проверьте список изменений.

```sh
npm install --save-dev --save-exact @fission-ai/openspec@latest
npx --no-install openspec update
npx --no-install openspec --version
npx --no-install openspec list
```

`overrides` в `package.json` применяет исправленные версии `cross-spawn` и `tar` к OpenSpec 2.2.0. При обновлении OpenSpec проверьте `npm audit` и пересмотрите эти переопределения.

Для обновления остальных npm-зависимостей используйте `npm outdated` и устанавливайте выбранные версии через `npm install --save-dev --save-exact`. После обновления Playwright повторите установку Chromium. При смене Node.js и npm обновите `.node-version` и требования в `package.json`. Запустите проверки и включите обновлённые lock-файлы, skills и лицензию в коммит, если они изменились.
