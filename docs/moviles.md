# Tempo en móvil (Capacitor)

La app nativa es la misma PWA de `public/` dentro de una WebView (Capacitor 9). Configuración en
`capacitor.config.json` (`appId` `com.chedex.tempo`, nombre `Tempo`, `webDir` `public`).

## Sesión y API desde la app

- El origen de la WebView es `https://localhost` (Android) o `capacitor://localhost` (iOS); la cookie
  `tempo_sid` (`SameSite=Lax; Path=/tempo`) no viaja a `https://chedex.app`.
- `public/app.js` detecta `window.Capacitor?.isNativePlatform?.()` y entonces:
  - usa la API absoluta `https://chedex.app/tempo/api`;
  - envía `X-Tempo-Client: native` y, si lo tiene, `Authorization: Bearer <id de sesión>`;
  - guarda en `localStorage` el `sessionId` que el Worker devuelve en el cuerpo al crear sesión
    (solo lo devuelve si llega `X-Tempo-Client: native`; la web sigue solo con cookie).
- El Worker (`worker/index.js`) responde CORS solo a `https://localhost` y `capacitor://localhost`,
  sin `Access-Control-Allow-Credentials`. Cualquier otro origen no recibe cabeceras CORS.
- La CSP de `public/index.html` permite `connect-src https://chedex.app` para la app.

## Login con Lichess (OAuth PKCE) en nativo

- Redirect URI de la app: `com.chedex.tempo://callback` (en la web sigue siendo
  `https://chedex.app/tempo/app/callback`). Lichess no exige registrar redirect URIs, pero **no está
  comprobado** que acepte un esquema propio: probarlo en un dispositivo antes de publicar.
- Flujo implementado en `public/app.js`: `startLogin` navega a `lichess.org/oauth` (Capacitor abre las
  URLs externas en el navegador del sistema), Lichess vuelve a `com.chedex.tempo://callback?code=…&state=…`,
  el sistema reabre la app y el listener `appUrlOpen` de `@capacitor/app` llama a `finishLogin`.
  El verificador PKCE va en `localStorage` en nativo (Android puede cerrar la WebView mientras tanto).
- **Android:** ya registrado en `android/app/src/main/AndroidManifest.xml` (actividad `MainActivity`,
  `launchMode="singleTask"`):

  ```xml
  <intent-filter>
    <action android:name="android.intent.action.VIEW" />
    <category android:name="android.intent.category.DEFAULT" />
    <category android:name="android.intent.category.BROWSABLE" />
    <data android:scheme="@string/custom_url_scheme" android:host="callback" />
  </intent-filter>
  ```

  `custom_url_scheme` vale `com.chedex.tempo` en `res/values/strings.xml`.
- **iOS:** en `ios/App/App/Info.plist` (tras crear el proyecto, ver abajo):

  ```xml
  <key>CFBundleURLTypes</key>
  <array>
    <dict>
      <key>CFBundleURLName</key><string>com.chedex.tempo</string>
      <key>CFBundleURLSchemes</key><array><string>com.chedex.tempo</string></array>
    </dict>
  </array>
  ```

  Y en `ios/App/App/AppDelegate.swift`, el método `application(_:open:options:)` debe llamar a
  `ApplicationDelegateProxy.shared.application(...)` (la plantilla de Capacitor ya lo trae).

## Comportamiento nativo (Android)

- La web va empaquetada en el APK; no depende de `chedex.app/tempo/app` (cerrada). Solo la API es remota.
- Sin service worker en nativo (`app.js` solo lo registra en la web): evitaría servir un shell viejo.
- Botón atrás (`backButton` de `@capacitor/app`): en Jugar/Ranking/Perfil vuelve a Inicio; en Inicio sale.
- Barras del sistema: `SystemBars` con `style: "DARK"` (iconos claros) en `capacitor.config.json`;
  `main` suma `env(safe-area-inset-top/bottom)`; con WebView antigua Capacitor rellena con el
  `windowBackground` oscuro del tema.
- Solo vertical: `android:screenOrientation="portrait"` en `MainActivity` (Android 16+ puede ignorarlo
  en tablets/plegables grandes).

## Identidad (icono y splash)

`node scripts/android-assets.js` genera, sin dependencias (PNG con `node:zlib`), la «C» naranja
inclinada dentro del anillo de cuenta atrás, sobre `#171716`: capa delantera del icono adaptativo (`mipmap-*/ic_launcher_foreground.png`),
iconos legacy cuadrado y redondo, `splash.png` vertical/horizontal en todas las densidades, y
`docs/play/icon-512.png`, `docs/play/feature-1024x500.png` y los iconos de la PWA (`public/assets/icon-*.png`;
la marca de la cabecera es `public/assets/mark.svg`). El fondo del icono es el
color `ic_launcher_background` (`#171716`). En Android 12+ el splash es el del sistema
(`windowSplashScreen*` en `values/styles.xml`). Nombre «Tempo» en `strings.xml`; `versionName 1.0.0`,
`versionCode 3` (1.0.1) en `android/app/build.gradle` (subir `versionCode` en cada envío a Play).

## Flujo de trabajo

Tras cambiar `public/`: `npx cap sync android` (copia la web y los plugins a `android/`).
`android/app/src/main/assets/public`, `build/`, `.gradle/`, `local.properties`, APK/AAB y keystores
(`*.jks`, `*.keystore`, `keystore.properties`) están en `android/.gitignore`.

## Compilar el APK (Android)

Requisitos: JDK 21 y Android SDK con la plataforma `android-37` (`compileSdk 37`, `minSdk 26`).
Si Gradle no encuentra el SDK, crea `android/local.properties` (no se sube):
`sdk.dir=C\:\\Users\\<usuario>\\AppData\\Local\\Android\\Sdk`.

```sh
npx cap sync android
cd android
./gradlew assembleDebug        # APK de prueba: app/build/outputs/apk/debug/app-debug.apk
```

**Comprobado el 2026-12-02** en esta máquina: `assembleDebug` correcto (APK de 4,4 MB), instalado en el
emulador `Medium_Phone_API_37.0`: abre con el splash, carga Inicio con el top 3 de la API real, el reto
diario (`/daily`) carga y se juega, y atrás vuelve a Inicio y después sale.

## Publicar en Google Play

### 1. Clave de subida (una vez, fuera del repo)

```sh
keytool -genkeypair -v -keystore %USERPROFILE%\claves\tempo-upload.jks -alias tempo -keyalg RSA -keysize 2048 -validity 10000
```

Guarda el `.jks` y sus contraseñas fuera del repositorio y con copia de seguridad (si se pierde, hay que
pedir a Google un reinicio de la clave de subida). Nunca lo copies dentro de `chedex-tempo/`.

### 2. Decirle a Gradle dónde está

`android/app/build.gradle` lee cuatro valores de `gradle.properties` **del usuario**
(`%USERPROFILE%\.gradle\gradle.properties`, fuera del repo) o de variables de entorno:

```properties
TEMPO_UPLOAD_STORE_FILE=C:/Users/<usuario>/claves/tempo-upload.jks
TEMPO_UPLOAD_STORE_PASSWORD=...
TEMPO_UPLOAD_KEY_ALIAS=tempo
TEMPO_UPLOAD_KEY_PASSWORD=...
```

Sin `TEMPO_UPLOAD_STORE_FILE` no se crea la firma: `assembleDebug` sigue funcionando y `bundleRelease`
produce un AAB **sin firmar** (Play lo rechaza). No pongas estos valores en `android/gradle.properties`
(está en Git).

### 3. Generar el AAB

```sh
npx cap sync android
cd android
./gradlew bundleRelease        # app/build/outputs/bundle/release/app-release.aab
```

Comprobado el 2026-12-02 **sin** clave: `bundleRelease` compila (AAB sin firmar de 1,3 MB). La
compilación firmada no se ha probado aquí.

### 4. Play Console

1. Cuenta de desarrollador (pago único de 25 USD; verificación de identidad). Las cuentas personales
   nuevas deben hacer una **prueba cerrada con al menos 12 testers durante 14 días** antes de producción.
2. Crear la app «Tempo», idioma predeterminado español, tipo Juego, gratuita.
3. Al subir el primer AAB, aceptar **Play App Signing** (Google guarda la clave de la app; tú solo la de subida).
4. Subir `app-release.aab` a Prueba interna → Prueba cerrada → Producción.
5. Completar la ficha y los cuestionarios con `docs/play-ficha.md` (textos, capturas de `docs/play/`,
   clasificación de contenido, seguridad de los datos, público objetivo, URL de privacidad).

## iOS (requiere Mac con Xcode; no ejecutado aquí)

```sh
npm i @capacitor/ios
npx cap add ios
npx cap sync ios
npx cap open ios   # firmar con tu equipo de Apple Developer y archivar para App Store Connect
```

Añadir el esquema de URL en `Info.plist` (arriba). Cuenta Apple Developer (anual) necesaria.

## Pendiente

- iOS completo (proyecto, firma, App Store).
- Comprobar en dispositivo real: login con `com.chedex.tempo://callback` (abrir Lichess en el navegador
  del sistema y volver a la app) y que la sesión Bearer se conserva. En el emulador solo se comprobó
  el juego sin cuenta contra la API real (2026-12-02).
- Salir de una ronda a medias (atrás, logo o cerrar la app) y volver: el reloj del cliente empieza de
  nuevo, pero el servidor la cuenta como «Tiempo agotado» (visto en el emulador, 2026-12-02).
- Nombre «Tempo» **sin comprobar** en Google Play ni App Store (puede estar ocupado o ser confuso).
- Push: fuera de alcance.

## Política de privacidad (para Play)

URL pública: https://chedex.app/tempo/app/privacidad (fuente: `public/privacidad.html`).
