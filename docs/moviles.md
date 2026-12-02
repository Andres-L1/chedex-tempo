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

## Flujo de trabajo

Tras cambiar `public/`: `npx cap sync android` (copia la web y los plugins a `android/`).
`android/app/src/main/assets/public`, `build/`, `.gradle/`, `local.properties`, APK/AAB y keystores
están en `android/.gitignore`.

## Compilar el APK (Android)

Requisitos: JDK 21 y Android SDK con la plataforma `android-37` (el proyecto usa `compileSdk 37`,
`minSdk 26`). **En esta máquina (2026-12-02):** hay JDK 21 (Adoptium) y SDK en
`%LOCALAPPDATA%\Android\Sdk` con `platforms/android-36`, `android-37.0` y `build-tools 35/36`;
`ANDROID_HOME` no está definida y `adb` no está en el PATH. **No se ha compilado** el APK: la primera
compilación descarga Gradle 9.8 y dependencias.

```sh
# si Gradle no encuentra el SDK, crea android/local.properties (no se sube):
#   sdk.dir=C\:\\Users\\<usuario>\\AppData\\Local\\Android\\Sdk
cd android
./gradlew assembleDebug        # APK de prueba: app/build/outputs/apk/debug/app-debug.apk
./gradlew bundleRelease        # AAB para Google Play: app/build/outputs/bundle/release/
```

O con Android Studio: `npx cap open android` y Build > Generate Signed App Bundle.

## Firma

1. Crear la clave de subida **fuera del repositorio** y guardarla con copia de seguridad:
   `keytool -genkeypair -v -keystore tempo-upload.jks -alias tempo -keyalg RSA -keysize 2048 -validity 10000`.
2. Configurar `signingConfigs.release` en `android/app/build.gradle` leyendo un `keystore.properties`
   local (ignorado por Git) o variables de entorno; nunca contraseñas en el código.
3. Activar Play App Signing: Google guarda la clave de la app y tú solo la de subida.

## Subida a Google Play

1. Cuenta de desarrollador de Google Play (pago único) y alta de la app con id `com.chedex.tempo`.
2. Subir el AAB firmado a prueba interna; después cerrada/producción. Cuentas personales nuevas deben
   pasar una prueba cerrada con testers antes de producción.
3. Ficha: nombre, descripción, capturas, icono 512 px, clasificación de contenido, público objetivo.
4. **Política de privacidad:** Play exige una URL pública. Publicar `docs/privacidad.md` en una página
   de `chedex.app` (p. ej. `https://chedex.app/tempo/privacidad`; **aún no existe**) y enlazarla en la
   ficha y en la sección «Seguridad de los datos» (datos: id de sesión aleatorio, rondas, y con cuenta
   el usuario público de Lichess; sin anuncios ni compartición con terceros).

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
- Comprobar en dispositivo: login con el esquema propio, CORS/Bearer contra la API real, y que la
  WebView abre Lichess en el navegador del sistema.
- Nombre «Tempo» **sin comprobar** en Google Play ni App Store (puede estar ocupado o ser confuso).
- Icono y splash propios (ahora son los de la plantilla de Capacitor).
- Página pública de la política de privacidad.
- Push: fuera de alcance.

## Política de privacidad (para Play)

URL pública: https://chedex.app/tempo/app/privacidad (fuente: `public/privacidad.html`).
