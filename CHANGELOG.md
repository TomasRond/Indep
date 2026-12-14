# Historial de Indep

## v1.4.0 · 2026-12-14

### Agregó

- Versión web/PWA con el mismo código que el escritorio: se publica gratis en GitHub Pages y se instala en Android como app (funciona sin conexión gracias al service worker).
- Sincronización con Google Drive (archivo privado de la app, gratis): cada cambio se guarda primero en el dispositivo y se sube solo en segundo plano. Fusión registro por registro para que lo cargado en el celular y en la PC no se pise. La primera vez sube automáticamente los datos de la PC; si ya hay datos en Drive, ofrece fusionar, bajar o subir.
- Estado en vivo de la sincronización (Sincronizado hace X min, Guardando…, Modo sin conexión) con botón ↻ en Ajustes y una pastilla de acceso rápido.
- Puente gratuito para Coto Digital en Cloudflare Workers (cloudflare-worker/coto-proxy.js, listo para pegar) y campo "URL del puente Coto" en Ajustes. Si falla o no hay internet, se usan los precios guardados.
- En el celular: barra inferior fija (Inicio, Agenda, Despensa, Compras, Simulador y Más), ventanas convertidas en cajones que se cierran deslizando hacia abajo, Simulador por día (Lun a Dom, también deslizando) y accesos directos desde el ícono (Agregar gasto, Voy a comprar, Agenda).

### Modificó

- El escritorio y la web comparten el mismo núcleo (src/core): la lógica de cada pantalla es una sola.
- En celulares el fondo animado usa menos resolución, hasta 28 partículas por capa y desenfoque de hasta 12 px, con la misma estética.

## v1.3.4 · 2026-12-14

### Modificó

- Apariencia muestra el editor completo al entrar (sin modo administrador oculto). Los estilos listos quedan como una fila secundaria arriba, junto a "Guardar estética actual como defecto" y "Restaurar estética por defecto".
- Cinco acordeones: Color y luz base, Formas y movimiento, Desenfoque y resplandor (con Intensidad de glow), Textura del shader y Vidrio y tarjetas.
- Cada forma suma Grosor, Estela luminosa, Ángulo/Inclinación (los orbes se inclinan como elipse) y Dirección también en partículas. Con esos valores en 0 las capas se ven igual que antes.
- Luminosidad de 0 % a 100 %.

## v1.3.3 · 2026-12-14

### Agregó

- Movimientos: Editar y Eliminar en cada fila. Los gastos e ingresos se editan por completo; los que vienen de la Agenda o de Despensa ajustan importe, fecha y nota, y actualizan su origen. Los ajustes de saldo se pueden eliminar.
- Agenda: Eliminar suscripciones, recordatorios y cobros. Lo ya pagado o cobrado queda en Movimientos. Los cobros ya cobrados se pueden editar (nombre, nota y color).
- Débitos y acreditaciones automáticas: desde hoy, las suscripciones se descuentan solas el día del vencimiento y los cobros pendientes con fecha se acreditan solos ese día. Si eliminás uno de esos movimientos, no se vuelve a generar.

### Modificó

- Despensa: botón Editar visible en cada producto. Los extras de "Voy a comprar" también se pueden editar.

## v1.3.2 · 2026-12-14

### Modificó

- Buscar en Coto Digital: orden a la vista con Más baratos, Más baratos por kg/litro y Más caros, y filtro Solo con promo, que se combina con el tamaño.

## v1.3.1 · 2026-12-14

### Corrigió

- La búsqueda en Coto Digital ahora busca solo en el nombre del producto: "arroz" trae arroces y no toda la categoría "Arroz y Legumbres". Primero aparece lo que empieza con lo buscado.
- Se reconocen tamaños escritos como "1 Kgm", "500 Grm" o "1 Ltr" para calcular el precio por kg o litro.

## v1.3.0 · 2026-12-14

### Agregó

- Despensa con cuatro estados: Tengo, Para probar (sin stock, con precio y nutrición), Voy a comprar y Archivados.
- Ingrediente base con variantes de marca y tamaño: stock total sumado, comparador por $/kg, $/litro o $/unidad y "¿cuánto rinde este monto?".
- Packs con sub-paquetes ("2 paquetes + 15 u."), peso por unidad para pasar de unidades a gramos y porciones rápidas "a ojo" (1 mate = 40 g).
- Borrado definitivo de productos (uno o varios, con selección por toque largo o Ctrl/Shift) con aviso si estaban en el Simulador. Los gastos ya registrados se conservan.
- Búsqueda en Coto Digital desde la app (con caché, fotos, filtros por tamaño y orden por precio o $/kg) e historial de precios que nunca se borra.
- Autocompletado nutricional por código de barras con Open Food Facts, siempre editable a mano.
- Simulador: proyección económica y nutricional fija arriba con la diferencia en vivo, detalle por producto con silenciar y cambio rápido de marca.
- Grupos de consumo con nombre, color e ícono (Mis grupos), duplicar, "Guardar como grupo" desde la grilla, apagar por día y ajuste puntual sin tocar la plantilla.
- Asistente local que arma la semana según stock, presupuesto, precios y metas nutricionales, y resumen en texto para pegar en cualquier IA (copiar o compartir).
- Planificador "Voy a comprar": día de compra fijo o por descuento con cuenta regresiva en Agenda e Inicio, reposición automática del Simulador, extras, descuento de billetera (sin sumar promos propias de Coto), envío y modo changuito.
- "Ya hice la compra": se ajusta el total real, se suma el stock y se registra un solo gasto por única vez.
- Nueva pestaña Objetivos: plata guardada, margen libre por mes, disponible acumulado, objetivos simples o compuestos con checklist, links, prioridad y notas, monedas separadas (ARS, USDs ARC, USD billete) y "Te alcanza hoy / Lo juntás en X meses".
- Simulador de cuotas (3 a 18, con interés) y "Ya lo compré": al contado descuenta de la billetera; en cuotas las agenda en la Agenda.

### Modificó

- Editar producto ya no muestra el cartel de "solo proyección nutricional" y dice "Por 1 unidad".
- El Simulador usa más ancho en pantallas grandes, las tarjetas ocupan toda la columna, los controles se ven sin pasar el mouse y Editar/Eliminar de cada franja quedan en un menú •••.

## v1.2.0 · 2026-12-13

### Agregó

- Proyectado a fin de mes debajo del total: total actual + ingresos pendientes − gastos fijos pendientes, con el cálculo a la vista.
- Cada cuenta en dólares elige cómo se cotiza (Cripto, MEP, Blue, Oficial o un valor manual). Las cotizaciones se actualizan solas cada 10 minutos desde DolarApi, quedan guardadas para usar sin internet y se pueden refrescar con ↻.
- Pastilla con el último movimiento: abre una ventana con buscador, filtros por billetera y tipo, carga rápida y acceso al historial.
- Próximos en Agenda con confirmación en un toque (✓) y mini calendario con puntos para ingresos pendientes, pagos y descuentos.
- Botón flotante + para cargar un gasto, un ingreso o mover dinero entre billeteras.
- Ingresos y gastos fijos (se repiten todos los meses) o por única vez.
- Notas con formato (negrita, cursiva, subrayado, viñetas y tareas) en ingresos, gastos y cobros. Al marcar un cobro como cobrado, la nota pasa al ingreso.
- Descuentos por billetera (comercio, días, porcentaje, tope por compra o por mes y canal). Al cargar un gasto se ofrece el descuento del día y se guarda lo que pagaste y lo que ahorraste. Los días con descuento se marcan en los calendarios.
- Botón Quitar fecha en los cobros pendientes.

### Modificó

- Inicio deja la tabla de movimientos y suma el bloque de Próximos en Agenda con el mini calendario.
- Agenda muestra el resumen del mes en una barra debajo del título; la columna derecha queda solo para el día elegido.
- Ingresos pendientes cuenta solo lo que todavía no se cobró.

## v1.1.0 · 2026-12-13

### Agregó

- Copias de seguridad automáticas en segundo plano, al minuto de abrir y cada 15 minutos, además de la del cierre.
- Copias de seguridad simples: guardar una copia con un toque en Documentos › Indep respaldos y volver a una copia anterior desde una lista, sin buscar archivos.
- Antes de actualizar el formato de los datos se guarda una copia completa de datos.json como datos.backup.json.
- Fondo por capas: además de los pliegues calibrados se pueden sumar ondas de luz, orbes o anillos y partículas, cada una con su color, glow e intensidad, y encenderlas, duplicarlas, ordenarlas o eliminarlas.
- Estilos listos para el fondo: Calibrada, Serena, Aurora y Mínima.
- Modo administrador oculto con los ajustes finos y Guardar como estética por defecto.
- En el Simulador, botón ⋯ y mantener presionado para abrir las acciones en pantallas táctiles.

### Modificó

- Ventanas, tarjetas, listas, desplegables y modales comparten una superficie Dark Glass con un mínimo de opacidad, desenfoque y borde que mantiene el texto legible sobre la luz del fondo. Los valores calibrados del vidrio se conservan.
- El color de productos y eventos se muestra como acento lateral, sin rellenos.
- Apariencia se organiza en cinco grupos plegables. Sin modo administrador solo se ven el fondo y los estilos listos.
- Desplegables, modales, pestañas y grupos abren y cierran con transiciones suaves.
- Lenguaje más simple: Gastos del mes, Ingresos pendientes, Ver gasto y Nombre.

## v1.0.0 · 2026-12-09

### Agregó

- Simulador: menú contextual con clic derecho (Editar, Copiar, Cortar, Duplicar en este día, Apagar o Encender, Eliminar; Pegar y Agregar sobre un día vacío) y atajos Ctrl+C, Ctrl+X, Ctrl+V, Supr y Ctrl+Z.
- Simulador: apagar un consumo sin borrarlo y restar cantidad con un clic. La proyección de los próximos 7 días se recalcula al instante.
- Proyección nutricional de 7 días (calorías, proteínas, carbohidratos y grasas por día, acumulado y promedio) a partir de la información nutricional opcional de cada producto.
- Paleta de 24 colores (y color libre) para productos de Despensa, consumos del Simulador y eventos de Agenda.
- Instalador asistido para todo el equipo, en C:\Program Files\Indep por defecto y con carpeta elegible.

### Corrigió

- Al editar un consumo del Simulador ahora se puede cambiar el producto, la cantidad, el día y la franja. Si ya existe ese producto en el destino, las cantidades se suman.

## v0.9.0 · 2026-12-08

### Modificó

- Indep se distribuye con un instalador de un clic que se instala en la carpeta del usuario. El programa arranca directo desde disco, sin descomprimirse en cada apertura como la versión portable.
- La textura de piedra se sirve desde disco por un esquema propio, con una copia de 2048 px generada una vez y guardada en cache-indep. WebGL y CSS la decodifican en milisegundos.
- El contexto WebGL del shader se inicializa un frame después de pintar la interfaz.
- El proceso principal usa caché de compilación de Node.

### Corrigió

- Desinstalar Indep no borra los datos: datos.json, respaldos y texturas se conservan.

## v0.8.2 · 2026-12-08

### Modificó

- Nueva estética por defecto: luz #9F9FFE al 88% con luminosidad 100%, dos ondas, velocidad 50%, grano 100%, glow al 80% con radio 10%, color del shader en Subexponer color al 63%; vidrio negro puro al 10% con bordes al 2%; textura de ventanas en Normal al 2% con contraste 50% y ruido 11%.
- Restaurar estética por defecto aplica esos valores.

## v0.8.1 · 2026-12-08

### Corrigió

- Las listas desplegables usan un cristal oscuro propio y se leen sobre el contenido sin depender de la opacidad del vidrio.
- La flecha de los selectores queda centrada, tanto abierta como cerrada, y el texto queda alineado al centro.

### Modificó

- Los modos de fusión se muestran solo en castellano.

## v0.8.0 · 2026-12-08

### Agregó

- Botón Pendiente en Inicio con un modal de cobros pendientes: lista con fecha, billetera e importe, Marcar cobrado con confirmación en un segundo clic, edición y alta rápida en ARS o USD.
- Agenda como calendario financiero mensual: filtros con contador, grilla navegable con flechas del teclado, botón Hoy, resumen del mes con débitos, cobros esperados y próximo evento, y lista del día o del mes completo.
- Nuevo evento desde la Agenda con la fecha del día seleccionado ya cargada.
- Modo de fusión de color del shader con diez modos, incluido Color (HSL), e intensidad propia.
- Modo de fusión de color del vidrio, independiente de la textura.

### Modificó

- Las suscripciones, recordatorios y cobros se proyectan sobre los días del mes con indicadores por tipo.
- Los valores iniciales de los modos de color reproducen el aspecto anterior: Tintar en el shader y Normal en el vidrio.

## v0.7.1 · 2026-12-08

### Modificó

- Nueva estética por defecto: opacidad de la luz 85%, glow al 62% con radio 15%, textura del shader al 85% con escala 20%. El resto se mantiene.
- Restaurar estética por defecto aplica esos valores.

## v0.7.0 · 2026-12-08

### Agregó

- Desenfoque exclusivo del shader de fondo, de 0 a 50 px, sin afectar textos, botones ni vidrio.
- Glow del shader con intensidad y radio propios: un halo que ilumina el negro alrededor de cada pliegue y se suma donde las ondas se cruzan.
- Tooltip de cristal oscuro en la barra lateral contraída.

### Modificó

- El isotipo del ábaco entra una sola vez en cascada al abrir y, al pasar el cursor, desliza sus cuentas con escalonamiento y un destello metálico.
- Cada ícono de la barra lateral mueve su propia pieza al pasar el cursor o al activarse: trazo de Inicio, flechas de Movimientos, anillas de Agenda, barras de Gastos, tapa de Despensa, celdas del Simulador y engranaje de Ajustes.
- Ingreso, Gasto, Nuevo producto, Mover / Convertir y Cerrar tienen micro-animaciones precisas de 240 ms sin rebotes ni ciclos infinitos.
- La nitidez de los pliegues cubre desde el filo de un píxel hasta una transición amplia y sedosa.
- Los ítems de navegación ya no muestran el tooltip nativo del sistema.

## v0.6.2 · 2026-12-08

### Modificó

- La estética por defecto pasa a ser la configurada en Ajustes: luz blanca al 87% con luminosidad 150%, tres ondas nítidas con estela y curvatura al máximo, velocidad 83% y grano 94%; vidrio #030307 al 27% sin desenfoque y bordes al 4%; textura del shader al 95% en Superponer con escala 29%; textura de ventanas en Luz suave al 0% con escala 20%.
- Restaurar estética por defecto aplica esos valores.

## v0.6.1 · 2026-12-08

### Corrigió

- Los modos de fusión de ventanas, tarjetas y botones operan sobre la luz real del shader detrás del vidrio. Antes se fusionaban solo con el tinte y la textura se veía plana.
- Multiplicar, Superponer, Luz suave y Subexponer conservan el negro puro y marcan la piedra donde pasa la luz.
- El ruido de ventanas se ve también sobre el vidrio negro.
- La textura del shader se reduce con mipmaps: en escalas chicas ya no aparece ruido de muestreo.

### Modificó

- La escala de textura de ventanas usa un tamaño físico fijo, con el mismo grano en un botón y en una tarjeta.
- Una superficie dentro de otra muestra la textura de la contenedora sin duplicarla.
- Luz suave del shader usa la fórmula de Photoshop.
- El contenido se desplaza dentro del área principal y la barra lateral queda fija.

## v0.6.0 · 2026-12-08

### Agregó

- Diez modos de fusión para texturas de ventanas y botones, con contraste del 50% al 200%.
- Nueve modos de fusión en el shader, con intensidad y escala de textura propias.

### Corrigió

- La textura de vidrio se compone por debajo del texto y de los íconos.
- Sobreexponer color conserva negro puro donde los pliegues no emiten luz.

### Modificó

- El shader mezcla la imagen original o personalizada directamente en WebGL.
- Apariencia guarda los controles nuevos en las preferencias visuales opcionales. Los valores iniciales de fusión son Luz suave para el vidrio y Sobreexponer color para el shader.

## v0.5.0 · 2026-12-08

### Agregó

- Shader configurable de una a seis ondas, nitidez, estela, curvatura, velocidad y grano propio.
- Textura de piedra original incluida y carga local de imágenes JPG, PNG o WebP mediante el selector de archivos.
- Opacidad y zoom de textura por componente, ruido del vidrio y textura del fondo con controles independientes.
- Botón para restaurar las preferencias visuales de fábrica.

### Corrigió

- La velocidad cero conserva la posición del shader al congelarlo.

### Modificó

- Las preferencias opcionales de Apariencia admiten los nuevos controles y conservan el esquema de datos.

## v0.4.1 · 2026-12-08

### Agregó

- Apariencia permite elegir el tinte del vidrio, su opacidad, desenfoque y visibilidad de borde.
- Las preferencias de material se guardan en la clave visual existente con valores por defecto para perfiles anteriores.

### Corrigió

- Quitó el bisel superior blanco de los botones y superficies de vidrio.
- Dejó el consolidado directamente sobre el fondo y Ábaco solo en la barra lateral.

### Modificó

- Títulos y montos usan la pila Neue Haas Grotesk y los textos secundarios usan Helvetica. Las cifras usan números tabulares.
- El shader concentra la luz en tres pliegues de borde fino con desvanecimiento hacia negro puro.

## v0.4.0 · 2026-12-08

### Agregó

- Shader procedural WebGL con pliegues de luz, color configurable y controles en tiempo real de opacidad y luminosidad.
- Barra lateral flotante con modo compacto y estado persistente.
- Preferencias opcionales de Apariencia que usan el esquema de datos existente.

### Corrigió

- Al apagar el shader se cancela su animación y aparece el fondo negro.

### Modificó

- Las siete vistas adoptan cristal esmerilado, controles redondeados y navegación con píldoras.
- Se retiraron las imágenes y los efectos de fondo anteriores.

## v0.3.3 · 2026-12-08

### Agregó

- Despensa muestra valor del stock, alertas según la autonomía y el tamaño del pack, y un presupuesto estimado de reposición.
- Filtros por categoría y por necesidad de reposición, más un botón para descontar consumos puntuales desde cada fila.
- Exportación del ícono circular en 324 × 324 px.

### Corrigió

- Ábaco se integra a la interfaz sin fondo y queda estático. El ícono de Windows usa una versión más chica centrada sobre un círculo oscuro.

### Modificó

- La tabla de Despensa muestra stock, autonomía y costo por pack. Los indicadores se calculan al leer los registros, con el mismo esquema de datos.

## v0.3.2 · 2026-12-08

### Agregó

- Puentes que se estiran, abren y vuelven a unir mientras las cuentas se deslizan.

### Corrigió

- Adaptó Ábaco a una silueta compacta en rombo con puntos aislados en los extremos.

### Modificó

- Actualizó el sello estático y el ícono de Windows con la nueva silueta. Conservó el ciclo de cuatro segundos y la pasada rápida al interactuar o guardar.

## v0.3.1 · 2026-12-08

### Agregó

- Ábaco, una marca de tres filas de círculos blancos sobre negro con un ciclo de cuatro segundos.
- Una pasada rápida del logo al pasar el puntero o guardar cambios.

### Corrigió

- Unificó la marca que aparece en Inicio, la barra lateral y la carga.

### Modificó

- Reemplazó el sello y el ícono de Windows por la versión estática de Ábaco.

## v0.3.0 · 2026-12-08

### Agregó

- Despensa vacía al iniciar, con productos editables, cantidades y precios por pack, stock real y reposición con gasto opcional.
- Simulador semanal de lunes a domingo con franjas y cantidades editables, consumo proyectado, duración de pack y fecha estimada de reposición.
- Costo de consumo y de reposición por semana y mes, por producto y para toda la despensa.

### Corrigió

- Los filtros de Movimientos muestran categorías de ingresos y gastos.

### Modificó

- La barra lateral incluye Despensa y Simulador. Los respaldos anteriores conservan sus movimientos y su agenda al pasar al esquema nuevo.

## v0.2.0 · 2026-12-08

### Agregó

- Agenda con suscripciones, vista previa de impuestos y débitos, recordatorios por frecuencia y cobros pendientes o programados.
- Gastos por siete períodos, con gráfico, desglose de categorías y montos en USD pendientes de conversión histórica.

### Corrigió

- Quitó el contorno del título de Inicio cuando la navegación lleva el foco al encabezado.

### Modificó

- Simplificó Inicio y trasladó el detalle y la edición del MEP a Ajustes. ARC permite mostrar su equivalente en pesos.
- Reemplazó el collage por un fondo de grabados fundidos con grano y desenfoque continuo.
- Migra los datos de billeteras al abrir y guarda una copia del archivo anterior.

## v0.1.0 · 2026-12-08

### Agregó

- Inicio con Brubank en ARS, ARC en USD y total consolidado.
- Carga rápida, ajustes de saldo, conversiones entre cuentas propias e historial de movimientos.
- Dólar MEP automático con caché local y modo manual.
- Datos locales, hasta diez respaldos automáticos al cerrar, recuperación y respaldos JSON portables.
- Sello e iconografía SVG animados.
- Ajustes, versión visible, historial de cambios y respaldo de código por versión.

### Corrigió

- El sello, las líneas guía y el barrido se animan en la ventana real. Los íconos responden al foco, al puntero y al clic.

### Modificó

- Rediseñó la interfaz con láminas monocromas recortadas de las referencias, negro puro, grano móvil, bokeh y superficies ahumadas.
- Incorporó un calendario y selectores estilizados, señal animada para Dólar MEP y transiciones de pantalla y montos.
