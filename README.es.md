<div align="center">

<img src="build/icon.png" width="96" alt="Logo de Sonar">

# Sonar

**Tus estadísticas de Spotify en el escritorio, cualquier día del año, guardadas para siempre.**

[![CI](https://github.com/MarcoR52/sonar-music-stats/actions/workflows/ci.yml/badge.svg)](https://github.com/MarcoR52/sonar-music-stats/actions/workflows/ci.yml)
[![Última versión](https://img.shields.io/github/v/release/MarcoR52/sonar-music-stats)](https://github.com/MarcoR52/sonar-music-stats/releases/latest)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-green.svg)](LICENSE)
![Plataforma: Windows](https://img.shields.io/badge/plataforma-Windows%2010%20%7C%2011-blue)

[English](README.md) · Español

<img src="docs/screenshots/overview.es.png" alt="Resumen de Sonar: tiempo escuchado, top de artistas, canciones y álbumes, momentos destacados y mapa de calor" width="100%">

</div>

El Wrapped de Spotify llega una vez al año, y la mayoría de webs de estadísticas solo enseñan una lista corta. Sonar
es una app de Windows que guarda **todo tu historial de escucha en tu propio PC** y lo convierte en un dashboard
completo que puedes abrir cuando quieras.

## Funciones

- **Cualquier periodo:** semana, mes, año, todo el historial o un rango propio, con un calendario para saltar a cualquier fecha.
- **Tops:** tus 50 artistas, canciones, álbumes y géneros, por tiempo o por reproducciones, con portadas reales.
- **Hábitos:** calendario anual estilo GitHub, mapa de calor por día y hora, rachas, sesiones, saltos, aleatorio y dispositivos.
- **Descubrimiento:** artistas nuevos cada mes, hitos, "obsesiones" (días seguidos con una canción) y favoritas olvidadas.
- **Historial:** cada escucha, día a día, con su hora, cuánto la escuchaste y de dónde llegó (este PC u otro dispositivo).
- **Fichas de artista y canción:** evolución mes a mes, a qué hora suenan, primera y última escucha, y su puesto en tu historial.
- **Wrapped cuando quieras:** tus últimos 365 días (o todo tu historial) como una historia animada, con adivinanzas, tu
  edad musical y una imagen vertical de cualquier pantalla para compartir.
- **Registro en directo:**
  - **En este PC, al instante.** Sonar lee lo que suena en Spotify desde el control multimedia de Windows y guarda cada canción al terminar.
  - **En el móvil y la tablet**, a través de [ListenBrainz](https://listenbrainz.org), aunque el PC esté apagado.
- **Todo tu historial** desde la exportación gratuita *Historial de reproducción ampliado* de Spotify, unido a lo recogido en directo sin duplicados.
- **Privado por diseño:** todo se guarda en una base de datos SQLite local. Sin cuenta, sin servidor y sin puertos de red abiertos.
- **En inglés y en español.**

<img src="docs/screenshots/wrapped.es.png" alt="Wrapped: tu año como una historia animada" width="100%">

<sub>Las capturas usan datos de ejemplo inventados.</sub>

## Instalación

1. Descarga **`Sonar-Setup-x.y.z.exe`** desde la [última versión](https://github.com/MarcoR52/sonar-music-stats/releases/latest).
2. Ábrelo. El instalador aún no está firmado digitalmente, así que Windows SmartScreen mostrará *"Windows protegió tu PC"*:
   pulsa **Más información → Ejecutar de todas formas**. No necesita permisos de administrador.
3. Sonar se abre, se queda en la bandeja del sistema y puede arrancar con Windows (Ajustes → *Arrancar con Windows*).
   Se actualiza solo cuando sale una versión nueva.

Necesita Windows 10 u 11 (64 bits). El registro en el PC funciona con la app de escritorio de Spotify.

## Cómo meter tus datos

Sonar empieza vacía. Puedes combinar estas fuentes; lo que se solape solo cuenta una vez.

| Fuente | Qué aporta | Cómo se configura |
| --- | --- | --- |
| **Exportación de Spotify** | Todo tu historial desde que creaste la cuenta, con saltos, aleatorio y dispositivo | En spotify.com → *Cuenta → Privacidad*, pide el **Historial de reproducción ampliado**. Llega por correo en unos días; arrastra los `Streaming_History_Audio_*.json` a *Ajustes*. |
| **Este PC** | Lo que suena en la app de escritorio de Spotify, en cuanto termina cada canción | No hay que configurar nada. |
| **ListenBrainz** | Lo que suena en tus otros dispositivos, aunque el PC esté apagado | Crea una cuenta gratis en [listenbrainz.org](https://listenbrainz.org), conecta Spotify (y Last.fm, opcional) en *Settings → Connect services* y pon tu usuario en *Ajustes* de Sonar. |

<details>
<summary><b>Opcional: importar Last.fm más rápido</b></summary>

ListenBrainz importa los scrobbles de Last.fm con una cola que puede tardar horas. Reconectar Last.fm en su web te
pone el primero de la cola. Si pegas en *Ajustes* la cookie de tu sesión de listenbrainz.org, Sonar lo hace por ti
cada 15 minutos, y lo que escuches en el móvil llega al dashboard en unos 15–25 minutos.

La cookie da acceso a tu cuenta de ListenBrainz. Se guarda solo en la base de datos local de Sonar, no se vuelve a
mostrar en la interfaz y solo se envía a listenbrainz.org.

</details>

## Cómo funciona

- **App de escritorio:** [Electron](https://www.electronjs.org). La interfaz y los datos se sirven con un protocolo
  privado `sonar://` dentro de la app, así que nunca se abre ningún puerto de red.
- **Almacenamiento:** el SQLite que trae Node (`node:sqlite`), en un único archivo en `%APPDATA%\Sonar`.
- **Sin dependencias en ejecución** salvo el actualizador: JavaScript sin frameworks y gráficas SVG propias.
- **Sin duplicados:** cada servicio apunta una hora distinta para la misma escucha (inicio o fin de la canción).
  Las escuchas de la misma canción que llegan por fuentes distintas a menos de una canción de distancia se unen. Dos
  escuchas seguidas de la misma fuente son una repetición real y cuentan las dos. Las colaboraciones cuentan para
  todos sus artistas.
- **Portadas:** salen del servicio público oEmbed de Spotify, con los identificadores de canción de tus datos. Las
  fotos de artista y las portadas que falten salen de la búsqueda pública de Deezer.
- **Géneros:** de [MusicBrainz](https://musicbrainz.org) o, si no los tiene, de Wikidata, iTunes y Deezer. Puedes corregirlos en la ficha de
  cada artista. No hace falta ninguna clave.

## Desarrollo

Necesita [Node.js](https://nodejs.org) 22.13 o superior.

```bash
npm install
npm start              # arrancar la app
npm test               # tests (node:test)
npm run format         # Prettier
npm run screenshots    # regenerar docs/screenshots con datos de ejemplo
npm run dist           # crear el instalador de Windows en dist/
```

Las versiones las crea GitHub Actions: al subir una etiqueta como `v1.0.1` se compila el instalador y se publica.

## Privacidad

Tu historial de escucha nunca sale de tu PC. Sonar solo se conecta a:

- **ListenBrainz**, para leer tu historial público (solo si pones tu usuario).
- **El servicio oEmbed de Spotify** y **la búsqueda de Deezer**, para las portadas y los artistas de cada canción.
- **MusicBrainz**, **Wikidata** y **la búsqueda de iTunes**, para los géneros de tus artistas. Deezer e iTunes dan también el año de tus
  canciones, para la edad musical.
- **GitHub**, para buscar actualizaciones.

## Licencia

[MIT](LICENSE) © 2026 Marco. Sonar es un proyecto independiente y no está afiliado a Spotify, Last.fm ni ListenBrainz.
