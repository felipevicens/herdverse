# herdverse

Un mundo pixel-art para ver y atender a tus agentes de [herdr](https://herdr.dev).

Cada agente es una criatura pequeña que trabaja en su mesa, se levanta a por un café cuando está libre, celebra cuando termina y levanta la mano cuando necesita un permiso. Desde el propio visor puedes leer lo que hace, ver su plan y contestarle.

> **English:** a local, free, zero-token pixel-art viewer for [herdr](https://herdr.dev). It shows every AI agent herdr detects (Claude Code, Codex, Gemini, OpenCode and more) as a small creature in a live world, alerts you when one is blocked, and can optionally show its terminal and history and accept or reject Claude permission prompts. Install it with `herdr plugin install felipevicens/herdverse`; there is a demo action that needs no agents. Tested with herdr 0.9.0 on Linux (WSL2).

## Qué promete

- **Gratis y abierto** (MIT).
- **Cero tokens al ejecutarse.** No llama a ningún modelo ni a ninguna red. Habla solo con el socket local de herdr.
- **Cualquier agente que herdr detecte.** El tipo de agente decide el color y el accesorio de la criatura.
- **Solo lectura por defecto.** Leer pantallas, leer historiales y contestar permisos son permisos aparte, y los tienes que pedir tú.

## Instalar

Es un plugin de herdr. Una sola vez:

```sh
herdr plugin install felipevicens/herdverse
```

(Publicado en https://github.com/felipevicens/herdverse.) Herdr enseña un resumen de lo que va a ejecutar y pide confirmar. Hace falta Node 20 o superior.

## Abrirlo

Desde herdr, con el selector de acciones de plugins o con `herdr plugin action invoke`:

| Acción | Qué hace |
|---|---|
| `herdverse.demo` | agentes simulados (incluye permisos, planes e historial falsos); no toca tus agentes. Sirve para probar y para grabar |
| `herdverse.open` | tus agentes reales, **solo lectura** |
| `herdverse.open-controls` | tus agentes reales con todos los permisos: leer pantallas e historial, contestar permisos, escribir, cambiar de modo y abrir sesiones |

Cada acción abre una pestaña de herdr donde corre el puente, y el navegador se abre solo en el visor. Si no se abre, copia la dirección `visor:` que verás en esa pestaña. **Cierra la pestaña para pararlo.**

Para abrirlo con un atajo, añade a tu `config.toml` de herdr:

```toml
[[keys.command]]
key = "prefix+v"
type = "plugin_action"
command = "herdverse.open"
description = "herdverse"
```

Para actualizar: `herdr plugin update`. Para quitarlo: `herdr plugin uninstall herdverse`.

Los permisos de `herdverse.open-controls` son los de las banderas de abajo. Si quieres otros, o cambiar el aspecto, crea `config.json` en la carpeta de configuración del plugin (`herdr plugin config-dir herdverse`) y herdverse lo usará sin pedirte nada más.

## Probarlo sin plugin

Con el repo clonado, sin instalar nada: `node bridge/cli.mjs --demo`. Con tus agentes, con herdr en marcha: `node bridge/cli.mjs`.

## Qué se ve

| Estado de herdr | Qué hace la criatura |
|---|---|
| `working` | trabaja de espaldas en su mesa |
| `blocked` | levanta la mano con un aviso rojo `!` |
| `done` | salta con confeti y un aviso verde `✓` |
| `idle` | pasea por la sala, se sienta en el sofá, juega a la recreativa o va a por café |
| `unknown` | aparece como un fantasma gris |

Cada workspace de herdr es una sala. La cabecera de la sala suma los tokens de sus agentes (`↑` entrada, `↓` salida, `◇` lectura de caché). El título de la pestaña cuenta los agentes bloqueados y, si lo permites, el navegador te avisa cuando uno se bloquea con la pestaña oculta.

El tipo de agente que sale bajo cada criatura lleva su color: `claude` en naranja, `codex` en azul y `agy` multicolor, con un arcoíris que gira por las letras.

Al pasar el ratón sobre una criatura ves su título, su estado, sus tokens y su carpeta.

## Permisos

Todo lo que sale de "solo mirar" hay que activarlo con una bandera.

| Bandera | Qué permite |
|---|---|
| (ninguna) | ver estados y tokens |
| `--allow-read` | abrir la terminal del agente al hacer clic: pantalla y últimas líneas |
| `--allow-history` | pestaña de historial: mensajes, herramientas, **planes** y tareas de la sesión de Claude |
| `--allow-actions` | además de leer, **aceptar una vez**, **rechazar** o **ir al panel** de un agente bloqueado |
| `--allow-mode` | además de leer, **cambiar el modo de permisos y el modelo de Claude, agy o Codex** desde el panel (modos: manual, editar, plan o auto; Codex solo tiene normal y plan) |
| `--allow-launch` | **abrir una sesión nueva** de Claude, Codex o agy en una carpeta, desde el botón "+ Sesión", y **cerrar un agente** con el botón "Cerrar agente" del panel |
| `--allow-input` | además de leer, **escribir una línea** al agente desde el panel, como teclearla y pulsar Enter |

`--no-allow-read`, `--no-allow-history`, `--no-allow-actions`, `--no-allow-input`, `--no-allow-mode` y `--no-allow-launch` apagan un permiso aunque el archivo de configuración lo active. `--no-tokens` desactiva la suma de tokens. `--anonymize` oculta títulos, rutas y sesiones, y por eso no se puede combinar con la lectura ni con el historial.

### Cómo contesta a los permisos

Contestar un permiso desde el navegador es delicado, así que hay varias barreras:

- Solo contesta a Claude. Con otros agentes puedes leer y saltar al panel (el cambio de modo sí vale también para agy y Codex).
- Lee las opciones de la pantalla y elige por su texto (`Yes` exacto o `No`). Nunca envía un número fijo, porque el orden cambia según la pregunta. Jamás elige "no volver a preguntar" ni "cambiar a modo auto".
- Antes de enviar y justo al enviar comprueba que el agente sigue bloqueado y con la misma secuencia de estado que viste. Si algo cambió, no manda nada.
- Los formularios con opciones propias de Claude (los que acaban en "Enter to select") salen como un botón por opción. El puente mueve la selección con las flechas, comprueba en pantalla que quedó en esa opción y solo entonces pulsa Enter. No se ofrecen "Type something" ni "Chat about this".
- El aviso de confianza de carpeta es una acción aparte: botón "Confiar en esta carpeta", que pide confirmar mostrando la ruta, y solo si el aviso se reconoce entero. Nunca se acepta como "Aceptar una vez".
- La petición exige origen propio, token en cabecera y un cuerpo pequeño en JSON.

### Cambiar el modo de Claude, agy y Codex

Con `--allow-mode` el panel muestra cuatro botones (Manual, Editar, Plan, Auto) y marca el modo que el agente enseña en su pie. Funciona con Claude Code, con Antigravity (`agy`) y con Codex, que solo alterna entre normal y plan (muestra "Plan mode" a la derecha de su última línea) y por eso su panel enseña solo esos dos botones. Ambos cambian de modo con Shift+Tab, que es un ciclo (agy lo recorre en otro orden y muestra el modo a la derecha de su última línea, sin etiqueta cuando es manual), así que el puente pulsa de uno en uno, lee el pie tras cada pulsación y se detiene al llegar. Si da la vuelta entera sin llegar (por ejemplo, un Claude sin modo auto), para y lo dice. No se cambia con el agente bloqueado en una pregunta. Pasar a **Auto** pide confirmación, porque Claude deja de preguntar por los permisos.

### Cambiar el modelo

Con `--allow-mode` el panel tiene un botón **Modelo**. Al pulsarlo, el puente escribe `/model` en el agente (por eso solo funciona con el agente libre, igual que escribirle una línea), lee los modelos que ofrece su propio selector, lo cierra y te los enseña como botones. Al elegir uno, mueve la selección hasta él, comprueba en pantalla que quedó ahí y confirma. Los modelos y sus nombres son los que da cada agente, no una lista fija.

Qué se guarda, según lo que comprobé con cada agente (2026-12-04):

- **Claude:** usa la tecla "solo esta sesión", así que no cambia tu modelo por defecto.
- **Codex:** también solo esta sesión (acepta el nivel de razonamiento que marca el selector).
- **agy:** su selector guarda el modelo elegido como predeterminado para las sesiones nuevas. Por eso el visor pide confirmación antes de cambiarlo.

Si la conversación de Claude ya está en caché, Claude avisa ("Switch model?") de que cambiar de modelo le hace releer todo el historial en el siguiente mensaje: es más lento y gasta más tokens. El puente nunca acepta ese aviso por su cuenta: lo cancela y el visor te pregunta; si aceptas, repite el cambio y pulsa "Yes, switch to ..." solo si el aviso es del modelo que pediste. Cada vez que abres la lista de modelos, el historial de Claude anota un par de líneas `/model` ("Kept model as ..."), porque el puente abre y cierra su selector.

El nivel de razonamiento no se toca. Si el selector de un agente cambia de aspecto y no se reconoce, el botón falla sin pulsar nada y puedes cambiarlo en el panel de herdr.

### Contexto de cada agente

Para los agentes Claude, el visor enseña cuánto contexto lleva cada uno **sin tocar al agente**: es lo que se envió al modelo en su última respuesta (entrada, lectura y creación de caché de la transcripción), así que se actualiza con el agente trabajando y no gasta nada. Se ve en el cuadro al pasar el ratón (`ctx 161k/600k · 27%`), en la cabecera del panel y como una barra fina bajo cada criatura que pasa de verde a ámbar y a rojo.

El límite de contexto no viene en la transcripción. Es el "Auto-compact window" que enseña `/context`, o sea el ajuste `autoCompactWindow` de Claude, y se lee de sus settings: `.claude/settings.local.json` y `.claude/settings.json` de la carpeta del agente y, si no, `~/.claude/settings.json`. Solo se lee ese número. Si Claude no lo tiene puesto, se muestra el uso sin porcentaje, y puedes darle un límite a herdverse en la configuración (`contextWindow`, por modelo, y manda sobre el de Claude):

```json
{ "contextWindow": { "claude-sonnet-5-5": 600000, "default": 200000 } }
```

`default` se usa cuando no hay ningún otro límite. Codex y agy no tienen todavía esta barra (no he encontrado dónde guardan el dato), pero sí el botón de abajo.

Con `--allow-input` el panel de Claude y de agy tiene un botón **Contexto**: escribe `/context` en el agente (solo si está libre), espera a que termine de pintar y te enseña el bloque "Context Usage" tal como lo muestra el propio agente, con sus colores y el desglose por categorías. El comando queda en el historial del agente, igual que con `/model`.

### Escribir al agente

`--allow-input` es el permiso más delicado, porque lo que escribes lo ejecuta un agente con tus permisos. Por eso:

- Es una bandera aparte de `--allow-actions`.
- Solo una línea (máximo 800 caracteres) y sin caracteres de control.
- Nunca se envía con el agente bloqueado en una pregunta: ahí contestas con los botones. El puente lo comprueba y herdr lo rechaza también por su cuenta.
- Esc dentro de la línea solo sale de ella; Esc fuera cierra el panel.

"Ir al panel" enfoca ese panel en herdr (cambia de workspace y de pestaña), pero el navegador sigue delante: tienes que mirar tu terminal para verlo.

### Abrir una sesión nueva

Con `--allow-launch` aparece el botón **+ Sesión**. Eliges el agente (Claude, Codex o agy) y la carpeta en un árbol que parte de tu carpeta personal: pulsa la flecha para abrir un nivel y el nombre para elegirla. También puedes escribir la ruta a mano, y las carpetas de los agentes que ya ves salen como atajos. El árbol solo enseña nombres de carpetas (nunca archivos), oculta las que empiezan por punto salvo que lo pidas y se pide al puente nivel a nivel, con el mismo permiso. Es un permiso aparte, porque arranca un proceso nuevo con tus permisos, y no implica leer pantallas. Lo que hace el puente:

- Valida que el agente sea uno de los tres y que la ruta sea absoluta, de una línea y una carpeta que exista.
- Abre una pestaña en el workspace que ya tiene esa carpeta o, si no hay ninguno, un workspace nuevo, sin quitarte el foco.
- Espera a que arranque el shell, entra en la carpeta y comprueba con herdr que está de verdad ahí. Si no, cierra lo que creó y no arranca nada.
- Arranca el agente sin argumentos y sin enviarle ningún texto, así que no gasta tokens. Una carpeta nueva para Claude le sale con el aviso de confianza, que se contesta con el botón del panel.
- Solo una apertura a la vez y con un par de segundos de espera entre ellas. No está disponible con `--demo` ni con `--anonymize`.

Con el mismo permiso, el panel de cada agente tiene el botón **Cerrar agente**. Pide confirmación (con el nombre, el tipo y la carpeta del agente, y un aviso extra si está trabajando) y, si aceptas, cierra su panel en herdr: el proceso termina y lo que no esté guardado se pierde. El puente solo comprueba el permiso y que el panel exista; la confirmación es del visor.

### Seguridad del puente

El puente escucha solo en `127.0.0.1`, exige un token aleatorio nuevo en cada arranque, valida `Host` y `Origin` (contra DNS rebinding y otras páginas web) y no envía cabeceras CORS. El texto de las terminales y de los historiales se pinta siempre como texto, nunca como HTML.

Al abrir el navegador en Linux/macOS, el puente usa un código de arranque de un solo uso (`?code=`) a través de un archivo HTML temporal (`0600`) en `HERDR_PLUGIN_STATE_DIR` (o `/tmp` fuera del plugin) y lo cambia por el token de sesión en cabecera, evitando que el token quede en la lista de procesos, el historial o `Referer`. En WSL/Windows se pasa el código de un solo uso y caducidad corta (60 s); con `--no-open` no se lanza ningún proceso y copias la URL. Ten en cuenta que los plugins de herdr no se ejecutan en sandbox: `herdverse.open` corre en solo lectura y `herdverse.open-controls` activa todos los permisos (si prefieres permisos granulares, usa `herdverse.open` junto con `HERDR_PLUGIN_CONFIG_DIR/config.json`).

## Idiomas

La interfaz está en **inglés** (por defecto) y en **español**. El visor elige el idioma así, por orden:

1. `?lang=es` en la dirección del visor.
2. `"lang": "es"` en la configuración, o `--lang es` al arrancar.
3. El idioma del navegador, que sigue el del sistema operativo.
4. Inglés, si el idioma del navegador no está disponible.

La terminal (`--help`, arranque, errores de configuración, textos de la demo) usa `--lang`, `HERDVERSE_LANG` o las variables habituales `LC_ALL` y `LANG`. Para añadir un idioma basta crear `web/i18n/<código>.js` con las mismas claves que `en.js` y registrarlo en `web/i18n.js`; una prueba comprueba que no falte ninguna clave.

Los mensajes de error del puente viajan como código y el visor los traduce; si llega uno sin traducción, se muestra el texto en inglés del puente.

## Configuración

Un archivo JSON opcional. La configuración base confiable se carga desde `--config RUTA` o, si no se indica, desde `config.json` en la carpeta de configuración del plugin (`HERDR_PLUGIN_CONFIG_DIR`) o `~/.config/herdverse/config.json`. Si además existe `./herdverse.json` en la carpeta actual, solo puede sobrescribir opciones visuales (`lang`, `view`, `panelLines`, `species`). Las banderas mandan sobre el archivo y los parámetros de la URL (`?scale=2`) mandan sobre todo. Hay un ejemplo en [`herdverse.example.json`](herdverse.example.json).

```json
{
  "lang": "en",
  "view": { "scale": 1.6, "bg": "slow", "cell": 8, "look": "agent" },
  "panelLines": 400,
  "species": {
    "claude": { "accessory": "scarf", "eyes": "chevron" },
    "aider":  { "accessory": "wizard", "eyes": "dots", "color": "#38bdf8" }
  }
}
```

- `lang`: idioma de la interfaz, `en` o `es`. Sin él, manda el del navegador.
- `view.scale`: tamaño de las criaturas (0,5 a 4). `view.bg`: `still`, `slow` o `full` para el fondo animado. `view.cell`: tamaño de la rejilla del fondo.
- `view.look`: `agent` (por defecto) da a cada agente su propio color, accesorio y ojos, estables según su panel; `species` hace iguales a todos los de un mismo tipo.
- `species.<tipo>`: `accessory` (`cap`, `sunglasses`, `scarf`, `guitar`, `maracas`, `headphones`, `party`, `crown`, `wizard`, `mustache` o `none`), `eyes` (`chevron`, `ticks`, `dots`, `caret`) y `color`. Con `view.look` en `species`, un tipo sin configurar recibe un accesorio y unos ojos estables según su nombre; lo que fijes aquí gana también sobre el azar de cada agente.
- Los permisos (`allowRead`, `allowHistory`, `allowActions`, `allowInput`, `allowMode`, `allowLaunch`) **no se aceptan en un `herdverse.json` de la carpeta actual**, porque podría venir de un repositorio ajeno. Ponlos en la carpeta de configuración del plugin, en `~/.config/herdverse/config.json` o usa `--config`.

El archivo se valida al arrancar y los errores salen todos juntos.

## Tokens

Para los agentes Claude se suma el campo `usage` de su transcripción (`~/.claude/projects/...`), con los subagentes incluidos. Solo se leen esos números, nunca el contenido de la conversación. Cada mensaje aparece repetido varias veces en el archivo, así que se cuenta una sola vez por identificador. Es uso, no dinero: el coste real depende del modelo y de tu plan.

## Requisitos y límites

- Node 20 o superior y [herdr](https://herdr.dev) en marcha. Probado con herdr 0.9.0 y Claude Code 2.1.
- Probado en Linux (WSL2). **Windows y macOS no están verificados** (el manifiesto del plugin declara linux y macos; en Windows herdr usa una tubería con nombre que el puente aún no habla); herdr usa un socket Unix y su ruta puede variar. Se acepta `HERDR_SOCKET` o `--socket RUTA`.
- Las APIs de herdr aún cambian antes de su 1.0.
- La terminal del panel conserva los colores y estilos de herdr (negrita, subrayado, colores de 16, 256 y 24 bits; los 16 primeros usan una paleta oscura propia, no el tema de tu terminal). Se refresca leyendo solo la pantalla visible del agente, que no lo toca. El botón **Historial largo** carga todo el scrollback una vez; herdr tiene que desplazar la pantalla del agente para leerlo, así que durante uno o dos segundos verás moverse esa terminal en herdr. Con la pestaña del navegador oculta no se lee nada.
- El historial lee los últimos 3 MB de la transcripción.
- Si tu Claude arranca en modo auto, no pregunta permisos y no hay nada que contestar.

## Desarrollo

```sh
npm test          # 188 pruebas, sin dependencias
npm run demo      # el visor con agentes simulados
```

No tiene dependencias de ejecución. La estructura es `bridge/` (puente Node: cliente del socket, estado, servidor, acciones, historial y tokens) y `web/` (el visor con Canvas 2D).

## Licencia

MIT, ver [`LICENSE`](LICENSE). Avisos de terceros, tipografía y arte en [`NOTICE.md`](NOTICE.md).
