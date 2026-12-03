# Guía: Cuentas de Servicio y Autenticación Google Cloud (Zero-Warning)

> **Última Actualización:** 3 de diciembre de 2026

Esta guía detalla la configuración de cuentas de servicio de Google Cloud Platform (GCP) para **Hub Academia**, alineada con `@google/genai` (Vertex AI) y `@google-cloud/storage` v8 sin advertencias de deprecación.

---

## 1. ¿Por qué usar una Cuenta de Servicio Dedicada?
* **Aislamiento de Privilegios (Menor Privilegio):** Si una credencial se compromete o rota, solo impacta a esta aplicación.
* **Control de Costos:** Permite auditar en GCP el consumo real de Vertex AI (Gemini / embeddings) y Google Cloud Storage.
* **Cuotas Independientes:** Evita colisiones de cuota con otros proyectos.

---

## 2. Creación de la Cuenta de Servicio y Roles Mínimos

En **Google Cloud Console → IAM y administración → Cuentas de servicio**:

1. Crea una cuenta dedicada (ej. `hubacademia-backend-service`).
2. Asigna **únicamente** los roles necesarios para los servicios activos:
   * **Vertex AI (`@google/genai` + embeddings RAG):**
     * Rol: `Usuario de Vertex AI` (`roles/aiplatform.user`) — permite inferencia Gemini (Tutor IA, reescritura RAG y diagnóstico) y generación de embeddings `text-multilingual-embedding-002`.
   * **Google Cloud Storage (`@google-cloud/storage` — portadas, imágenes de preguntas/casos/flashcards):**
     * Rol: `Administrador de objetos de Storage` (`roles/storage.objectAdmin`) limitado al bucket de producción (o combinación de Creator + Viewer si no se requiere borrado en cascada).
   * *(Nota: Los roles de Cloud Text-to-Speech y Google Drive API ya **NO** son necesarios porque TTS y Drive Sync fueron retirados del sistema).*

---

## 3. Credenciales en Local y Producción (`googleCredentials.js`)

El módulo `src/infrastructure/config/googleCredentials.js` centraliza la carga de credenciales para `@google/genai`, `GoogleAuth` y `@google-cloud/storage` de forma segura y **libre de advertencias de deprecación** (`keyFilename` y `credentials` obsoletos en `google-auth-library@11` / `@google-cloud/storage@8`):

### Fuentes soportadas (en orden de prioridad):
1. `GOOGLE_SERVICE_ACCOUNT_JSON` (JSON en string — recomendado en Vercel/producción).
2. `GOOGLE_CREDENTIALS_JSON` (JSON en string).
3. `GOOGLE_CREDENTIALS_BASE64` (JSON codificado en Base64).
4. `GOOGLE_APPLICATION_CREDENTIALS` (ruta local a un archivo JSON).
5. `./service-account-key.json` (solo desarrollo local, excluido por `.gitignore`).

### Implementación Zero-Warning e Inicialización Perezosa:
- `resolveGoogleAuthOptions()` parsea el JSON en memoria y construye un cliente `JWT` explícito (`{ authClient: new JWT({ email, key, scopes }), projectId }`) para `@google/genai` y `RagService`, sin pasar `keyFilename` ni mutar `process.env.GOOGLE_APPLICATION_CREDENTIALS`.
- `resolveStorageAuthOptions()` construye el cliente `GoogleAuth` + `JWT` desde la librería `google-auth-library@11` anidada en `@google-cloud/storage@8` con `jsonContent` en memoria, habilitando firma local RSA V4 (`getSignedUrl`) en `gcsMediaStorage.js` y `mediaController.js` con **0 advertencias de deprecación y 0 `MetadataLookupWarning`**.
- Tanto `src/infrastructure/storage/gcsMediaStorage.js` como los clientes de IA (`TutorAiService`, `DiagnosticService`, `RagService`, `MediaController`) utilizan **inicialización perezosa (lazy)**, evitando instanciaciones prematuras y garantizando un arranque del servidor con **0 advertencias**.

---

## 4. Variables de Entorno Recomendadas

```env
# Producción (Vercel): pega el JSON completo de la cuenta de servicio
GOOGLE_SERVICE_ACCOUNT_JSON='{"type":"service_account","project_id":"..."}'

# O en desarrollo local:
GOOGLE_APPLICATION_CREDENTIALS="./service-account-key.json"

# Proyecto y ubicación Vertex AI (@google/genai)
GOOGLE_CLOUD_PROJECT="tu-proyecto-gcp"
VERTEX_GENERATIVE_LOCATION="global"
GOOGLE_CLOUD_LOCATION="us-central1"

# Bucket de Google Cloud Storage
GCS_BUCKET_NAME="bucket-exclusivo-hubacademia-prod"
```

---

## 5. Seguridad
* **Nunca** versiones `service-account-key.json` en Git.
* No otorgues `Owner` ni `Editor` a la cuenta de servicio.
* Rota las claves periódicamente cada 6–12 meses.
