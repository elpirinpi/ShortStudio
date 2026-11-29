# Transcribir en español

En Ajustes selecciona **Whisper Base** y, al crear el proyecto, selecciona **Español** si es el idioma de la grabación. Tiny se mantiene como opción rápida. Base intenta evaluar varias hipótesis; la carga y el tiempo de cálculo dependen del equipo y de la compatibilidad del motor. No hace falta enviar el vídeo a un servicio externo.

Si Whisper reconoce texto pero no puede alinearlo, se conserva el texto dentro de la ventana de audio que lo produjo. En ese caso los tiempos de las palabras son aproximados; no equivalen a una alineación acústica.

## Comparación antes de publicar

Usa la misma muestra autorizada y la misma transcripción humana para ambas versiones. Incluye una voz clara, una muestra con ruido, nombres propios y un vídeo de más de cinco minutos. Anota el modelo, idioma, tiempo de cálculo y palabras insertadas, omitidas o sustituidas. Para comparar reconocimiento calcula WER = (inserciones + omisiones + sustituciones) / palabras de referencia, normalizando mayúsculas y puntuación por igual. Para sincronía contrasta por separado la entrada y salida de los subtítulos con la grabación. No deduzcas precisión lingüística a partir de pruebas de timestamps.
