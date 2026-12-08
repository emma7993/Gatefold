// Aviso de privacidad y Términos (beta). Borrador para revisión legal.
// Llena los datos del responsable aquí; aparecen en ambos documentos.
export const LEGAL = {
  responsable: 'Jesús Emmanuel Díaz Ortiz',
  domicilio: 'Av. Carlos Lazo 100, Santa Fe, La Loma, Álvaro Obregón, 01389, Ciudad de México, México',
  correo: 'privacidad@gatefoldapp.app', // datos personales (derechos ARCO)
  contacto: 'hola@gatefoldapp.app', // dudas generales
  actualizado: '8 de diciembre de 2026',
};

export type LegalBlock = { h?: string; p?: string; list?: string[] };
export type LegalDoc = { title: string; intro: string; blocks: LegalBlock[] };

const L = LEGAL;

export const PRIVACY: LegalDoc = {
  title: 'Aviso de privacidad',
  intro: `Última actualización: ${L.actualizado}. Gatefold está en beta privada.`,
  blocks: [
    {
      h: '1. Quién es responsable de tus datos',
      p: `${L.responsable}, persona física con actividad empresarial, con domicilio en ${L.domicilio} ("Gatefold", "nosotros"), es responsable del tratamiento de tus datos personales conforme a la Ley Federal de Protección de Datos Personales en Posesión de los Particulares y su normativa. Contacto para datos personales: ${L.correo}. Dudas generales: ${L.contacto}.`,
    },
    {
      h: '2. Qué datos tratamos',
      list: [
        'Identificación y cuenta: correo electrónico, nombre de usuario, nombre visible, foto de perfil, ubicación y biografía (si las agregas), y el proveedor con el que entras (Google o correo).',
        'Actividad en la app: calificaciones, reseñas, comentarios, colecciones, discos en tu sección Físico (incluidos los códigos de barras que escaneas), diario de escuchas, a quién sigues, "me gusta", bloqueos y reportes.',
        'Gustos musicales: géneros, artistas y discos favoritos, formato preferido y tus respuestas al cuestionario, y lo que marcas como "Más como este" o "No me interesa".',
        'Comentarios de la beta: lo que escribes en "Comentarios" y la pantalla desde la que lo envías.',
        'Uso de la app: pantallas que visitas, duración de tus visitas y acciones como guardar, reseñar o compartir un disco (sin el texto de tus búsquedas ni de tus reseñas). Se borra a los 13 meses.',
        'Historial de Spotify, solo si decides importarlo: el archivo se lee en tu dispositivo y únicamente guardamos los artistas y discos que elijas agregar.',
        'Datos técnicos: tipo de dispositivo y navegador, versión de la app, errores de la app y registros básicos de seguridad.',
      ],
    },
    { p: 'No te pedimos datos personales sensibles. Te pedimos no incluirlos en reseñas o comentarios públicos.' },
    {
      h: '3. Para qué los usamos',
      p: 'Finalidades necesarias para el servicio:',
      list: [
        'Crear y administrar tu cuenta e iniciar sesión.',
        'Mostrar tu perfil, colecciones, reseñas y actividad según la privacidad que elijas (cuenta pública o privada).',
        'Recomendarte discos a partir de tus gustos y tu actividad.',
        'Funciones sociales: seguir, solicitudes, notificaciones, "me gusta" y comentarios.',
        'Seguridad: prevenir abuso, atender reportes y bloqueos, y cumplir obligaciones legales.',
        'Atender tus solicitudes y comentarios, y mejorar la app durante la beta.',
        'Entender cómo se usa la app (estadísticas internas de uso que solo ve el equipo) para corregir fallas y mejorarla.',
      ],
    },
    {
      p: 'Finalidades secundarias (puedes negarte sin perder el servicio):',
      list: [
        'Elaborar estadísticas y perfiles de audiencia agregados y anónimos (por ejemplo, géneros más escuchados por región) para artistas, sellos y anunciantes. Nunca vendemos tus datos personales identificables.',
        'Enviarte novedades, promociones y beneficios de artistas, sellos y tiendas, solo si lo aceptaste.',
      ],
    },
    { p: `Puedes negarte o retirar tu consentimiento para estas finalidades en Ajustes → Editar mis gustos, o escribiendo a ${L.correo}.` },
    {
      h: '4. Con quién compartimos tus datos',
      p: 'No transferimos tus datos personales a terceros para sus propios fines sin tu consentimiento. Usamos proveedores que los tratan por cuenta nuestra (encargados), con medidas de seguridad y confidencialidad:',
      list: [
        'Supabase (base de datos, autenticación y almacenamiento; servidores fuera de México).',
        'Cloudflare (alojamiento del sitio web).',
        'Resend (envío de correos al equipo con tus comentarios, reportes y errores de la app).',
        'Google (solo si eliges "Continuar con Google": recibimos tu nombre, correo y foto).',
      ],
    },
    {
      p: 'Para mostrar información de discos consultamos catálogos públicos (Deezer, MusicBrainz, Cover Art Archive, Apple iTunes). A ellos solo les enviamos lo que buscas o escaneas, no tus datos de cuenta. Lo que publiques como público (perfil, reseñas, colecciones públicas) puede verlo cualquier persona.',
    },
    {
      h: '5. Tus derechos ARCO y cómo ejercerlos',
      p: `Puedes acceder a tus datos, rectificarlos, cancelarlos u oponerte a su tratamiento, así como revocar tu consentimiento. Escribe a ${L.correo} desde el correo de tu cuenta, con tu nombre de usuario, el derecho que quieres ejercer y una descripción clara. Te responderemos en un plazo máximo de 20 días hábiles y, si procede, lo haremos efectivo dentro de los 15 días hábiles siguientes.`,
    },
    { p: 'Además, desde Ajustes puedes editar tu perfil, hacer tu cuenta privada y eliminar tu cuenta con todos sus datos.' },
    {
      h: '6. Conservación y seguridad',
      p: 'Conservamos tus datos mientras tengas tu cuenta. Al eliminarla borramos tu perfil y tu actividad; algunos registros de seguridad pueden conservarse el tiempo que exija la ley. Usamos cifrado en tránsito, control de acceso por fila en la base de datos y acceso restringido del equipo.',
    },
    {
      h: '7. Almacenamiento en tu dispositivo',
      p: 'Guardamos tu sesión y algunas preferencias en el almacenamiento local de tu navegador o teléfono para mantenerte conectado. No usamos cookies de publicidad de terceros.',
    },
    {
      h: '8. Menores de edad',
      p: 'Gatefold no está dirigido a menores de 13 años. Si eres menor de 18, necesitas la autorización de tu madre, padre o tutor.',
    },
    {
      h: '9. Cambios a este aviso',
      p: 'Si cambiamos este aviso te lo diremos en la app. Si no estás de acuerdo con el tratamiento de tus datos, puedes acudir a la autoridad competente en protección de datos personales.',
    },
  ],
};

export const TERMS: LegalDoc = {
  title: 'Términos y condiciones',
  intro: `Última actualización: ${L.actualizado}. Al usar Gatefold aceptas estos términos.`,
  blocks: [
    {
      h: '1. El servicio',
      p: `Gatefold es una app para calificar, reseñar y coleccionar álbumes completos, operada por ${L.responsable}. Está en beta privada: puede tener fallas, cambiar o detenerse, y se ofrece "tal cual".`,
    },
    {
      h: '2. Tu cuenta',
      list: [
        'Eres responsable de lo que pasa en tu cuenta y de mantener seguro tu acceso.',
        'Tu nombre de usuario no puede suplantar a otra persona, artista o marca.',
      ],
    },
    {
      h: '3. Tu contenido',
      p: 'Tus reseñas, comentarios, colecciones y fotos siguen siendo tuyos. Nos das una licencia gratuita, no exclusiva y mundial para alojarlos, mostrarlos y adaptarlos a la app (por ejemplo, en tarjetas para compartir) mientras estén publicados. Puedes borrarlos cuando quieras.',
    },
    {
      h: '4. Reglas de convivencia',
      list: [
        'Nada de acoso, amenazas, discursos de odio ni contenido sexual o violento explícito.',
        'Nada de spam, publicidad no solicitada ni suplantación.',
        'No publiques datos personales de otras personas ni contenido que infrinja derechos de autor.',
        'Puedes bloquear y reportar perfiles, reseñas, comentarios y colecciones. Podemos quitar contenido o suspender cuentas que incumplan estas reglas.',
      ],
    },
    {
      h: '5. Música, portadas y enlaces',
      p: 'La información y portadas de los discos vienen de catálogos de terceros (Deezer, MusicBrainz, Cover Art Archive, Apple) y pertenecen a sus titulares. Los enlaces a plataformas de streaming y tiendas son de terceros con sus propios términos. Gatefold no reproduce ni vende música.',
    },
    {
      h: '6. Responsabilidad',
      p: 'En la medida que la ley lo permita, no somos responsables por daños indirectos, pérdida de datos ni por contenido publicado por otras personas usuarias. Nada de esto limita tus derechos como consumidor.',
    },
    {
      h: '7. Terminación',
      p: 'Puedes dejar de usar Gatefold y eliminar tu cuenta en cualquier momento desde Ajustes. Podemos suspender cuentas que incumplan estos términos.',
    },
    {
      h: '8. Ley aplicable',
      p: `Estos términos se rigen por las leyes de los Estados Unidos Mexicanos. Dudas o aclaraciones: ${L.contacto}. Para temas de tus datos personales: ${L.correo}.`,
    },
  ],
};
