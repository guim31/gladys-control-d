# Control D

Siga su filtrado DNS [Control D](https://controld.com) desde Gladys: vea si
cada perfil filtra, cuántos dispositivos lo usan, sus consultas y consultas
bloqueadas de las últimas 24 horas, y pause el filtrado un cuarto de hora
desde el panel cuando una web deje de cargar.

> **Desarrollada sin cuenta de Control D: sus comentarios son bienvenidos.**
> La integración sigue la referencia oficial de la API; se ha probado contra
> una simulación fiel de la API y contra la API real con un token falso. Si
> algo no funciona como se describe, díganoslo en el
> [foro de Gladys](https://community.gladysassistant.com) o en las
> [issues](https://github.com/guim31/gladys-control-d/issues).

## Lo que necesita

- Gladys Assistant 5.1.0 o posterior, con acceso a internet (Control D es un
  servicio en la nube).
- Una cuenta de Control D.
- Un **token de API**: en el panel de Control D, **Preferences** → **API** →
  cree un token. Un token **Read** basta para seguir sus perfiles. Para
  pausarlos desde Gladys, cree un token **Write**.
- Para las estadísticas: los análisis activados en sus dispositivos Control D
  (**Devices** → un dispositivo → **Analytics**, _Some_ o _Full_).

## Instalación

1. Instale la integración desde el catálogo de Gladys.
2. En **Configuración**, pegue su **token de API**.
3. **Perfiles a seguir**: déjelo vacío para seguir todos los perfiles de la
   cuenta, o escriba sus nombres o identificadores separados por comas (por
   ejemplo `Casa, Niños`).
4. Guarde y haga clic en **Probar la conexión**: el mensaje lista cada perfil,
   si filtra, sus dispositivos y sus consultas.
5. Abra la pestaña **Descubrir**: un dispositivo por perfil. Haga clic en
   **Añadir**, elija una habitación y guarde.

Opciones:

- **Permitir pausar el filtrado**: desactivada por defecto, Gladys solo lee.
  Activada (con un token Write), el interruptor, el widget y las escenas
  pueden pausar un perfil.
- **Leer las estadísticas**: consultas y consultas bloqueadas de las últimas
  24 horas, leídas cada 15 minutos como máximo. Desactivada, los dispositivos
  no tienen funciones de estadísticas.
- **Intervalo de actualización**: con qué frecuencia se leen los perfiles, de
  1 a 10 minutos (5 minutos por defecto).
- **Apagar el interruptor de filtrado**: la duración de la pausa que inicia el
  interruptor, de 5 minutos a un día (15 minutos por defecto). Control D
  siempre termina una pausa por sí mismo; volver a encender el interruptor la
  termina antes.
- **Idioma de los nombres de funciones**: inglés, francés, alemán o español.
  Los nombres se asignan al añadir un dispositivo (francés por defecto).

## El dispositivo de cada perfil

| Función                     | Qué es                                                           |
| --------------------------- | ---------------------------------------------------------------- |
| Filtrado                    | Interruptor: encendido, el perfil filtra; apagado, está en pausa |
| Dispositivos                | Dispositivos Control D activos que usan este perfil (1.º o 2.º)  |
| Consultas (24 h)            | Consultas del perfil en las últimas 24 horas                     |
| Consultas bloqueadas (24 h) | Consultas bloqueadas en las últimas 24 horas                     |
| Consultas bloqueadas (%)    | Proporción de consultas bloqueadas, en %, redondeada             |

Las tres estadísticas solo existen si **Leer las estadísticas** está
activada: activar o desactivar la opción hace que Gladys proponga
**Actualizar** el dispositivo en la pestaña Descubrir. La insignia del
dispositivo indica **Cloud** cuando Control D responde e **Inaccesible** si
no.

## Panel

Añada el widget **Control D** a un panel. Por defecto muestra todos los
perfiles seguidos; elija uno en su configuración para mostrar solo ese.
Muestra las consultas, las consultas bloqueadas y la proporción bloqueada de
las últimas 24 horas, el estado de cada perfil (filtrado, en pausa con los
minutos restantes, inaccesible) y el número de dispositivos. Sus botones,
visibles cuando la pausa está permitida:

- **Pausa 15 min** y **Pausa 1 h**: pausan el filtrado de inmediato;
- **Reactivar**: termina la pausa. Muestra una marca mientras todos los
  perfiles filtran.

Dos ajustes ocultan las estadísticas y los botones.

## Escenas

### Disparadores

- **Filtrado Control D en pausa**: se ha pausado un perfil, desde Gladys o
  desde otro lugar (la app o el panel de Control D). Filtre por perfil y por
  origen (_Desde Gladys_ o _Fuera de Gladys_). Las acciones pueden leer el
  nombre del perfil y la duración de la pausa (`duration_minutes`).
- **Filtrado Control D reanudado**: un perfil vuelve a filtrar. El origen
  indica si la pausa terminó sola (_Fin de la pausa_), desde Gladys o desde
  otro lugar; `paused_minutes` indica cuánto duró.

### Acciones

- **Pausar el filtrado Control D**: pausa un perfil, o todos si el campo
  queda vacío, durante un número de minutos (15 por defecto, un día como
  máximo). Las acciones siguientes pueden leer cuántos perfiles se pausaron.
- **Reanudar el filtrado Control D**: termina la pausa de un perfil, o de
  todos.
- **Leer las estadísticas de Control D**: lee las consultas de las últimas
  24 horas en una frase, como «En las últimas 24 horas, Control D recibió
  105.785 consultas DNS y bloqueó 13.050 (12,3 %).», en el idioma de la
  configuración. Las acciones siguientes pueden enviarla (`sentence`) o usar
  las cifras (`queries_last_day`, `blocked_last_day`, `blocked_percent`).

El interruptor _Filtrado_ también se puede usar con la acción estándar de
Gladys que controla un dispositivo. Pausar y reanudar requieren **Permitir
pausar el filtrado**; si no, la acción falla con un mensaje que lo indica.

### Ideas de escenas

- **Hora de los deberes**: los días de colegio a las 17:00, _Reanudar el
  filtrado Control D_ en el perfil Niños, por si estuviera en pausa.
- **Informe de la noche**: cada día a las 21:00, _Leer las estadísticas de
  Control D_, y envíe la salida `sentence` en un mensaje.
- **¿Quién ha pausado?**: _Filtrado Control D en pausa_ con el origen _Fuera
  de Gladys_ → envíe un mensaje «{{triggerEvent.data.profile}} en pausa
  durante {{triggerEvent.data.duration_minutes}} min».

## Límites

- **Pausas hechas fuera de Gladys**: la referencia de la API no dice si
  Control D indica una pausa al leer los perfiles. Si lo hace, el interruptor
  y los disparadores siguen las pausas hechas en la app de Control D. Si no,
  solo se conocen las pausas pedidas por Gladys (se conservan tras un reinicio), y una pausa terminada antes en la app de Control D aparece en pausa en Gladys hasta su fin previsto.
- **Estadísticas**: vienen de los análisis de Control D, que la referencia
  oficial de la API aún no describe (la integración las lee como la
  integración comunitaria de Home Assistant). Sin análisis en sus
  dispositivos, los contadores se quedan en 0.
- **Solicitudes**: Control D no publica cuota para su API. Con los ajustes
  por defecto, la integración hace 2 solicitudes cada 5 minutos, más 4 por perfil cada 15 minutos para las estadísticas, y de nuevo cuando Leer las estadísticas de Control D o Probar la conexión pide cifras de más de un minuto. Un rechazo por demasiadas
  solicitudes aparece en la pantalla de configuración: elija un intervalo
  más largo.
- **Seguridad**: el filtrado protege el hogar. La pausa está desactivada
  hasta que usted la permita, una pausa siempre termina sola, y una orden de
  voz que lo apaga todo solo pausa durante el tiempo configurado.

## Privacidad

Gladys guarda el token de API y solo se envía a Control D
(`api.controld.com` y su host de análisis bajo `analytics.controld.com`).
Nunca aparece en los registros. La integración solo guarda en su volumen
`/data` el fin de las pausas que ha pedido.

## Ayuda

El botón **Probar la conexión** indica lo que falla: token rechazado, perfiles no encontrados, estadísticas no disponibles; una pausa rechazada indica el motivo en su propio mensaje (un token Read, por ejemplo). Para lo demás, pregunte en el
[foro de Gladys](https://community.gladysassistant.com) o abra una
[issue](https://github.com/guim31/gladys-control-d/issues).

Control D es una marca de Control D Inc. Esta integración no está afiliada a
Control D.
