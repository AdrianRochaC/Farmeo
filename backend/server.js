// server.js - Backend con Login, Registro y Gestión de Usuarios
const express = require('express');
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

// Cargar variables de entorno explícitamente desde la carpeta actual
dotenv.config({ path: path.join(__dirname, '.env') });
// Agregar importación de los endpoints de preferencias
const {
  updateBackgroundImage,
  getBackgroundImage
} = require('./userPreferences.js');

// Importar funciones corregidas de métricas de cargos
const { getCargoMetrics } = require('./cargosMetrics.js');

// Importar servicio de reportes Excel
const excelReportService = require('./excelReportService.js');

// Importar servicio de video y OpenAI
const videoProcessor = require('./videoProcessor.js');
const aiService = require('./aiService.js');
const OpenAI = require('openai');

// Importar configuración de Google Drive
// Google Drive removido - usando almacenamiento local simple

// Importar configuraciones centralizadas PRIMERO
const { dbConfig, createConnection, testConnection } = require('./config/database.js');
const appConfig = require('./config/app.js');

const app = express();
const PORT = appConfig.server.port;
const JWT_SECRET = appConfig.jwt.secret;

// En CommonJS __dirname ya está disponible

// Configuración de OpenAI para el chatbot
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY || 'OPENAI_API_KEY'
});

// Middleware para verificar JWT (compatible con versiones antiguas)
async function verifyToken(req, res, next) {
  var authHeader = req.headers.authorization;
  var token = authHeader ? authHeader.split(' ')[1] : null;

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Token no proporcionado'
    });
  }

  try {
    var decoded = jwt.verify(token, JWT_SECRET);

    // Verificar que el usuario sigue activo
    const connection = await createConnection();
    const [userRows] = await connection.execute('SELECT id, activo FROM usuarios WHERE id = ?', [decoded.id]);
    await connection.end();

    if (userRows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    if (!userRows[0].activo) {
      return res.status(403).json({
        success: false,
        message: 'Usuario desactivado'
      });
    }

    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Token inválido'
    });
  }
}

// Middleware CORS configurado para desarrollo y producción (compatible con versiones antiguas)
var corsOptions = {
  origin: function (origin, callback) {

    // Permitir requests sin origin (como mobile apps o curl)
    if (!origin) {
      return callback(null, true);
    }

    // Permitir localhost para desarrollo
    if (origin.indexOf('localhost') !== -1 || origin.indexOf('127.0.0.1') !== -1) {
      return callback(null, true);
    }

    // Permitir cualquier dominio de Render
    if (origin.indexOf('onrender.com') !== -1) {
      return callback(null, true);
    }

    // Permitir farmeoa.com
    if (origin.indexOf('farmeoa.com') !== -1) {
      return callback(null, true);
    }

    // Para desarrollo, permitir cualquier origen
    if (process.env.NODE_ENV !== 'production') {
      return callback(null, true);
    }

    // En producción, permitir solo orígenes específicos
    var allowedOrigins = appConfig.cors.allowedOrigins;

    // Verificar si el origen está en la lista exacta
    if (allowedOrigins.indexOf(origin) !== -1) {
      return callback(null, true);
    }

    // Verificar patrones con wildcard
    for (var i = 0; i < allowedOrigins.length; i++) {
      var allowedOrigin = allowedOrigins[i];
      if (allowedOrigin.includes('*')) {
        var pattern = allowedOrigin.replace(/\*/g, '.*');
        var regex = new RegExp('^' + pattern + '$');
        if (regex.test(origin)) {
          return callback(null, true);
        }
      }
    }

    callback(new Error('No permitido por CORS'));
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  credentials: true,
  optionsSuccessStatus: 200
};

app.use(cors(corsOptions));

// Middleware de logging para todas las peticiones
app.use((req, res, next) => {
  console.log('=== PETICIÓN RECIBIDA ===');
  console.log('Method:', req.method);
  console.log('Path:', req.path);
  console.log('Origin:', req.headers.origin);
  console.log('User-Agent:', req.headers['user-agent']);
  console.log('Authorization:', req.headers.authorization ? 'Presente' : 'Ausente');
  next();
});

// Middleware adicional para CORS (backup)
app.use((req, res, next) => {
  console.log('=== MIDDLEWARE CORS BACKUP ===');
  console.log('Origin:', req.headers.origin);
  console.log('Method:', req.method);
  console.log('Path:', req.path);

  const origin = req.headers.origin;

  // Permitir cualquier dominio de Render
  if (origin && origin.includes('onrender.com')) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.header('Access-Control-Allow-Credentials', 'true');
    console.log('CORS BACKUP: Permitiendo dominio de Render:', origin);
  }
  // Permitir localhost para desarrollo
  else if (origin && (origin.includes('localhost') || origin.includes('127.0.0.1'))) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.header('Access-Control-Allow-Credentials', 'true');
    console.log('CORS BACKUP: Permitiendo localhost:', origin);
  }
  // Permitir requests sin origin
  else if (!origin) {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    console.log('CORS BACKUP: Permitiendo request sin origin');
  }

  // Manejar peticiones OPTIONS
  if (req.method === 'OPTIONS') {
    console.log('CORS BACKUP: Respondiendo a OPTIONS');
    return res.sendStatus(200);
  }

  next();
});

// Configurar límites de payload más grandes para imágenes
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Directorios de uploads dentro de backend
const videosDir = path.join(__dirname, 'uploads', 'videos');
const documentsDir = path.join(__dirname, 'uploads', 'documents');

// Crear carpetas si no existen
if (!fs.existsSync(videosDir)) {
  fs.mkdirSync(videosDir, { recursive: true });
}
if (!fs.existsSync(documentsDir)) {
  fs.mkdirSync(documentsDir, { recursive: true });
}

// Servir las carpetas como archivos estáticos (públicas)
app.use('/uploads/videos', express.static(videosDir, {
  setHeaders: (res, path) => {
    // Headers específicos para videos
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range');

    // Headers para streaming de video
    if (path.endsWith('.mp4')) {
      res.setHeader('Content-Type', 'video/mp4');
    }
  }
}));

// RUTA: Verificar si un archivo de video existe
app.get('/api/check-video/:filename', verifyToken, async (req, res) => {
  try {
    const { filename } = req.params;
    const videoPath = path.join(videosDir, filename);

    console.log('🔍 === VERIFICACIÓN DE VIDEO ===');
    console.log('📁 Filename:', filename);
    console.log('📂 Video path:', videoPath);
    console.log('📁 Videos directory:', videosDir);
    console.log('✅ Directory exists:', fs.existsSync(videosDir));
    console.log('✅ File exists:', fs.existsSync(videoPath));

    // Listar archivos en el directorio para debug
    try {
      const files = fs.readdirSync(videosDir);
      console.log('📋 Files in videos directory:', files);
    } catch (dirError) {
      console.log('❌ Error reading videos directory:', dirError.message);
    }

    if (fs.existsSync(videoPath)) {
      const stats = fs.statSync(videoPath);
      console.log('✅ File found:', {
        size: stats.size,
        modified: stats.mtime,
        isFile: stats.isFile()
      });

      res.json({
        success: true,
        exists: true,
        size: stats.size,
        modified: stats.mtime,
        path: videoPath
      });
    } else {
      console.log('❌ File not found:', videoPath);
      res.json({
        success: true,
        exists: false,
        message: 'Archivo no encontrado',
        searchedPath: videoPath
      });
    }
  } catch (error) {
    console.error('❌ Error verificando archivo:', error);
    res.status(500).json({
      success: false,
      message: 'Error verificando archivo',
      error: error.message
    });
  }
});

// RUTA: Verificar estado de videos después de subir
app.get('/api/videos/status', verifyToken, async (req, res) => {
  try {
    console.log('🔍 === ESTADO DE VIDEOS ===');
    console.log('📁 Videos directory:', videosDir);
    console.log('✅ Directory exists:', fs.existsSync(videosDir));

    if (!fs.existsSync(videosDir)) {
      return res.json({
        success: false,
        message: 'Directorio de videos no existe',
        path: videosDir
      });
    }

    const files = fs.readdirSync(videosDir);
    const videoFiles = files.filter(file =>
      file.endsWith('.mp4') ||
      file.endsWith('.avi') ||
      file.endsWith('.mov') ||
      file.endsWith('.wmv')
    );

    // Obtener información detallada de cada archivo
    const videoInfo = videoFiles.map(filename => {
      const filePath = path.join(videosDir, filename);
      const stats = fs.statSync(filePath);
      return {
        filename,
        size: stats.size,
        modified: stats.mtime,
        created: stats.birthtime,
        path: filePath
      };
    });

    console.log('📋 Archivos encontrados:', files);
    console.log('🎬 Videos encontrados:', videoFiles);
    console.log('📊 Información detallada:', videoInfo);

    res.json({
      success: true,
      directory: videosDir,
      allFiles: files,
      videoFiles: videoFiles,
      videoInfo: videoInfo,
      count: videoFiles.length,
      totalSize: videoInfo.reduce((sum, file) => sum + file.size, 0)
    });
  } catch (error) {
    console.error('❌ Error obteniendo estado de videos:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo estado de videos',
      error: error.message
    });
  }
});

// RUTA: Debug completo de videos
app.get('/api/debug/video-status', verifyToken, async (req, res) => {
  try {
    console.log('🔍 === DEBUG COMPLETO DE VIDEOS ===');

    const debugInfo = {
      timestamp: new Date().toISOString(),
      googleDrive: {
        configured: !!(process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY),
        clientEmail: process.env.GOOGLE_CLIENT_EMAIL ? '✅ Configurado' : '❌ No configurado',
        privateKey: process.env.GOOGLE_PRIVATE_KEY ? '✅ Configurado' : '❌ No configurado',
        folderId: process.env.GOOGLE_DRIVE_FOLDER_ID || 'No configurado'
      },
      localStorage: {
        videosDir: videosDir,
        exists: fs.existsSync(videosDir),
        files: []
      },
      system: {
        nodeVersion: process.version,
        platform: process.platform,
        memoryUsage: process.memoryUsage()
      }
    };

    // Listar archivos locales
    if (fs.existsSync(videosDir)) {
      try {
        const files = fs.readdirSync(videosDir);
        debugInfo.localStorage.files = files.map(file => {
          const filePath = path.join(videosDir, file);
          const stats = fs.statSync(filePath);
          return {
            name: file,
            size: stats.size,
            modified: stats.mtime,
            isFile: stats.isFile()
          };
        });
      } catch (error) {
        debugInfo.localStorage.error = error.message;
      }
    }

    console.log('📋 Información de debug:', debugInfo);

    res.json({
      success: true,
      debug: debugInfo
    });

  } catch (error) {
    console.error('❌ Error en debug de videos:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo información de debug',
      error: error.message
    });
  }
});

// RUTA: Listar archivos de video (solo para debug)
app.get('/api/debug/videos', verifyToken, async (req, res) => {
  try {
    console.log('🔍 === LISTANDO ARCHIVOS DE VIDEO ===');
    console.log('📁 Videos directory:', videosDir);
    console.log('✅ Directory exists:', fs.existsSync(videosDir));

    if (!fs.existsSync(videosDir)) {
      return res.json({
        success: false,
        message: 'Directorio de videos no existe',
        path: videosDir
      });
    }

    const files = fs.readdirSync(videosDir);
    const videoFiles = files.filter(file =>
      file.endsWith('.mp4') ||
      file.endsWith('.avi') ||
      file.endsWith('.mov') ||
      file.endsWith('.wmv')
    );

    console.log('📋 All files:', files);
    console.log('🎬 Video files:', videoFiles);

    res.json({
      success: true,
      directory: videosDir,
      allFiles: files,
      videoFiles: videoFiles,
      count: videoFiles.length
    });
  } catch (error) {
    console.error('❌ Error listando videos:', error);
    res.status(500).json({
      success: false,
      message: 'Error listando videos',
      error: error.message
    });
  }
});

// RUTA: Servir video con mejor manejo de errores y logging
app.get('/api/video/:filename', (req, res) => {
  try {
    const { filename } = req.params;
    const videoPath = path.join(videosDir, filename);

    console.log('🎬 === SOLICITUD DE VIDEO ===');
    console.log('📁 Filename:', filename);
    console.log('📂 Video path:', videoPath);
    console.log('✅ Existe:', fs.existsSync(videoPath));

    // Verificar que el archivo existe
    if (!fs.existsSync(videoPath)) {
      console.log('❌ Video no encontrado:', videoPath);
      return res.status(404).json({
        success: false,
        message: 'Video no encontrado'
      });
    }

    // Configurar headers CORS y de video
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');

    // Obtener estadísticas del archivo
    const stats = fs.statSync(videoPath);
    const fileSize = stats.size;
    const range = req.headers.range;

    console.log('📊 File size:', fileSize, 'bytes');
    console.log('🔍 Range header:', range);

    if (range) {
      // Manejar streaming de video
      const parts = range.replace(/bytes=/, "").split("-");
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunksize = (end - start) + 1;

      console.log('📦 Streaming:', { start, end, chunksize });

      const file = fs.createReadStream(videoPath, { start, end });
      const head = {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': 'video/mp4',
      };
      res.writeHead(206, head);
      file.pipe(res);
    } else {
      // Servir archivo completo
      const head = {
        'Content-Length': fileSize,
        'Content-Type': 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=3600'
      };
      res.writeHead(200, head);
      fs.createReadStream(videoPath).pipe(res);
    }

    console.log('✅ Video enviado correctamente');
  } catch (error) {
    console.error('❌ Error sirviendo video:', error);
    res.status(500).json({
      success: false,
      message: 'Error cargando video'
    });
  }
});

// Configuración de almacenamiento para videos (en memoria para subir a Cloudinary)
const videoStorage = multer.memoryStorage();
const upload = multer({
  storage: videoStorage,
  limits: {
    fileSize: 500 * 1024 * 1024 // 500MB máximo para videos
  }
});

// Configuración de Multer para imágenes de fondo (en memoria para guardar en DB)
const backgroundImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB máximo
  },
  fileFilter: function (req, file, cb) {
    // Permitir solo imágenes
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Solo se permiten archivos de imagen'), false);
    }
  }
});

// Configuración de Multer para análisis de video con IA (en memoria)
const videoAnalysisUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024 // 100MB máximo para videos
  },
  fileFilter: function (req, file, cb) {
    // Permitir solo videos
    if (file.mimetype.startsWith('video/')) {
      cb(null, true);
    } else {
      cb(new Error('Solo se permiten archivos de video'), false);
    }
  }
});

// Importar servicio de Cloudinary
const {
  uploadDocumentToCloudinary,
  deleteDocumentFromCloudinary,
  extractPublicIdFromUrl
} = require('./config/cloudinary.js');

// Configuración de Multer para documentos (en memoria para Cloudinary)
const documentUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: function (req, file, cb) {
    // Permitir PDF, Word, Excel + Imágenes y Videos
    const allowedTypes = [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'image/jpeg',
      'image/png',
      'image/gif',
      'image/webp',
      'video/mp4',
      'video/quicktime',
      'video/x-msvideo'
    ];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Tipo de archivo no permitido'));
    }
  },
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB máximo
});

// Videos + adjunto PDF/Word al crear curso (dos campos)
const courseCreationUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: function (req, file, cb) {
    if (file.fieldname === 'courseAttachment') {
      const allowed = [
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      ];
      if (!allowed.includes(file.mimetype)) {
        return cb(new Error('Adjunto del curso: solo PDF o Word (.pdf, .doc, .docx)'));
      }
    }
    return cb(null, true);
  }
}).fields([
  { name: 'videoFile', maxCount: 1 },
  { name: 'courseAttachment', maxCount: 1 }
]);

function courseCreationUploadMiddleware(req, res, next) {
  courseCreationUpload(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'No se pudieron procesar los archivos del curso'
      });
    }
    next();
  });
}

// Servir documentos como archivos estáticos
app.use('/uploads/documents', express.static(documentsDir));


// Endpoint para subir documento (con asignación múltiple) - Cloudinary
app.post('/api/documents', verifyToken, documentUpload.single('document'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No se subió ningún archivo.' });
    }

    const { is_global, roles, users } = req.body;

    // Subir a Cloudinary
    console.log('☁️ Subiendo documento a Cloudinary...');
    const cloudinaryResult = await uploadDocumentToCloudinary(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype
    );

    const connection = await createConnection();

    // Verificar si el usuario es SuperAdmin
    const [userRows] = await connection.execute(
      'SELECT rol_detallado, rol FROM usuarios WHERE id = ?',
      [req.user.id]
    );
    const esSuperAdmin = userRows.length > 0 &&
      (userRows[0].rol_detallado === 'SuperAdmin' || userRows[0].rol === 'SuperAdmin');

    if (esSuperAdmin) {
      // SuperAdmin puede subir documento directamente
      const [result] = await connection.execute(
        `INSERT INTO documents (name, filename, mimetype, size, user_id, is_global) VALUES (?, ?, ?, ?, ?, ?)`,
        [
          req.file.originalname,
          cloudinaryResult.url,
          req.file.mimetype,
          cloudinaryResult.bytes || req.file.size,
          req.user.id,
          is_global === 'true' || is_global === true
        ]
      );
      const documentId = result.insertId;

      // Insertar targets (roles)
      if (roles) {
        const rolesArr = Array.isArray(roles) ? roles : JSON.parse(roles);
        for (const role of rolesArr) {
          await connection.execute(
            `INSERT INTO document_targets (document_id, target_type, target_value) VALUES (?, 'role', ?)`,
            [documentId, role]
          );
        }
      }

      // Insertar targets (usuarios)
      if (users) {
        const usersArr = Array.isArray(users) ? users : JSON.parse(users);
        for (const userId of usersArr) {
          await connection.execute(
            `INSERT INTO document_targets (document_id, target_type, target_value) VALUES (?, 'user', ?)`,
            [documentId, String(userId)]
          );
        }
      }

      await connection.end();
      console.log('✅ Documento subido exitosamente a Cloudinary');
      console.log('📄 URL de Cloudinary:', cloudinaryResult.url);
      return res.json({
        success: true,
        message: 'Documento subido exitosamente a Cloudinary.',
        cloudinaryUrl: cloudinaryResult.url,
        publicId: cloudinaryResult.public_id
      });
    } else {
      // Admin debe esperar aprobación - crear solicitud
      const descripcion = `Documento: ${req.file.originalname} - Global: ${is_global} - Roles: ${roles || 'N/A'} - Usuarios: ${users || 'N/A'}`;

      // Guardar datos del documento en JSON para cuando se apruebe
      const documentoData = JSON.stringify({
        name: req.file.originalname,
        mimetype: req.file.mimetype,
        size: cloudinaryResult.bytes || req.file.size,
        is_global,
        roles,
        users
      });

      await connection.execute(
        `INSERT INTO solicitudes_de_carga 
         (usuario_id, tipo_contenido, archivo_url, archivo_nombre, descripcion, estado, visible)
         VALUES (?, ?, ?, ?, ?, 'pendiente', 0)`,
        [
          req.user.id,
          'documento',
          cloudinaryResult.url,
          req.file.originalname,
          descripcion + ' | DATOS: ' + documentoData
        ]
      );

      // Notificar a SuperAdmins
      const [superAdmins] = await connection.execute(
        "SELECT id FROM usuarios WHERE (rol_detallado = 'SuperAdmin' OR rol = 'SuperAdmin') AND activo = 1"
      );

      for (const superAdmin of superAdmins) {
        await connection.execute(
          `INSERT INTO mensajes_chat (de_usuario_id, para_usuario_id, mensaje, tipo, leido)
           VALUES (?, ?, ?, 'notificacion', 0)`,
          [
            req.user.id,
            superAdmin.id,
            `Nuevo documento pendiente de aprobación: ${req.file.originalname}`
          ]
        );
        // También insertar en la tabla de notificaciones para la campana de la UI
        await connection.execute(
          `INSERT INTO notifications (user_id, message, type, data)
           VALUES (?, ?, ?, ?)`,
          [
            superAdmin.id,
            `Nuevo documento pendiente de aprobación: ${req.file.originalname}`,
            'nueva_solicitud',
            JSON.stringify({ requesterId: req.user.id, type: 'documento', fileName: req.file.originalname })
          ]
        );
      }

      await connection.end();
      return res.json({
        success: true,
        message: 'Documento enviado para aprobación. El SuperAdmin lo revisará antes de publicarlo.',
        pendiente_aprobacion: true
      });
    }
  } catch (error) {
    console.error('❌ Error subiendo documento:', error);
    res.status(500).json({ success: false, message: 'Error interno del servidor: ' + error.message });
  }
});

// Endpoint para listar documentos según permisos
app.get('/api/documents', verifyToken, async (req, res) => {
  try {
    const connection = await createConnection();
    // Obtener rol y user_id
    const [userRows] = await connection.execute('SELECT id, rol FROM usuarios WHERE id = ?', [req.user.id]);
    if (userRows.length === 0) return res.json({ success: true, documents: [] });
    const userId = String(userRows[0].id);
    const userRole = userRows[0].rol;
    // Si es Admin, mostrar todos los documentos
    if (userRole === 'Admin') {
      const [allDocs] = await connection.execute('SELECT * FROM documents ORDER BY created_at DESC');
      await connection.end();
      return res.json({ success: true, documents: allDocs });
    }
    // Documentos globales
    const [globalDocs] = await connection.execute(
      'SELECT * FROM documents WHERE is_global = 1 ORDER BY created_at DESC'
    );
    // Documentos por rol
    const [roleDocs] = await connection.execute(
      `SELECT d.* FROM documents d
       JOIN document_targets t ON d.id = t.document_id
       WHERE t.target_type = 'role' AND t.target_value = ?
       ORDER BY d.created_at DESC`,
      [userRole]
    );
    // Documentos por usuario
    const [userDocs] = await connection.execute(
      `SELECT d.* FROM documents d
       JOIN document_targets t ON d.id = t.document_id
       WHERE t.target_type = 'user' AND t.target_value = ?
       ORDER BY d.created_at DESC`,
      [userId]
    );
    // Unir y eliminar duplicados
    const allDocs = [...globalDocs, ...roleDocs, ...userDocs];
    const uniqueDocs = Array.from(new Map(allDocs.map(doc => [doc.id, doc])).values());
    await connection.end();
    res.json({ success: true, documents: uniqueDocs });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error interno del servidor.' });
  }
});

// Endpoint para obtener destinatarios de un documento
app.get('/api/documents/:id/targets', verifyToken, async (req, res) => {
  try {
    const connection = await createConnection();
    const docId = req.params.id;
    const [targets] = await connection.execute(
      'SELECT target_type, target_value FROM document_targets WHERE document_id = ?',
      [docId]
    );
    const roles = targets.filter(t => t.target_type === 'role').map(t => t.target_value);
    const users = targets.filter(t => t.target_type === 'user').map(t => t.target_value);
    await connection.end();
    res.json({ success: true, roles, users });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error interno del servidor.' });
  }
});

// Endpoint para actualizar un documento - Cloudinary
app.put('/api/documents/:id', verifyToken, documentUpload.single('document'), async (req, res) => {
  try {
    const docId = req.params.id;
    const { name, is_global, roles } = req.body;

    if (!name) {
      return res.status(400).json({ success: false, message: 'El nombre del documento es requerido' });
    }

    const connection = await createConnection();

    // Verificar que el documento existe
    const [existingDoc] = await connection.execute(
      'SELECT * FROM documents WHERE id = ?',
      [docId]
    );

    if (existingDoc.length === 0) {
      await connection.end();
      return res.status(404).json({ success: false, message: 'Documento no encontrado' });
    }

    const oldDoc = existingDoc[0];
    let cloudinaryUrl = oldDoc.filename; // Mantener la URL actual si no hay archivo nuevo

    // Si se sube un archivo nuevo, subirlo a Cloudinary y eliminar el anterior
    if (req.file) {
      // Eliminar el archivo anterior de Cloudinary si existe
      if (oldDoc.filename && oldDoc.filename.includes('cloudinary.com')) {
        try {
          const publicId = extractPublicIdFromUrl(oldDoc.filename);
          if (publicId) {
            await deleteDocumentFromCloudinary(publicId, 'raw');
            console.log('🗑️ Archivo anterior eliminado de Cloudinary');
          }
        } catch (deleteError) {
          console.warn('⚠️ No se pudo eliminar el archivo anterior de Cloudinary:', deleteError.message);
        }
      }

      // Subir nuevo archivo a Cloudinary
      console.log('☁️ Subiendo nuevo documento a Cloudinary...');
      const cloudinaryResult = await uploadDocumentToCloudinary(
        req.file.buffer,
        req.file.originalname,
        req.file.mimetype
      );
      cloudinaryUrl = cloudinaryResult.url;
    }

    // Actualizar el documento
    let updateQuery = 'UPDATE documents SET name = ?';
    let updateParams = [name];

    if (req.file) {
      updateQuery += ', filename = ?, mimetype = ?, size = ?';
      updateParams.push(cloudinaryUrl, req.file.mimetype, req.file.size);
    }

    updateQuery += ' WHERE id = ?';
    updateParams.push(docId);

    await connection.execute(updateQuery, updateParams);

    // Actualizar targets
    await connection.execute('DELETE FROM document_targets WHERE document_id = ?', [docId]);

    if (is_global === 'true') {
      await connection.execute(
        'INSERT INTO document_targets (document_id, target_type, target_value) VALUES (?, ?, ?)',
        [docId, 'global', 'all']
      );
    } else {
      const rolesArray = JSON.parse(roles || '[]');
      for (const role of rolesArray) {
        await connection.execute(
          'INSERT INTO document_targets (document_id, target_type, target_value) VALUES (?, ?, ?)',
          [docId, 'role', role]
        );
      }
    }

    await connection.end();
    console.log('✅ Documento actualizado exitosamente en Cloudinary');
    if (req.file) {
      console.log('📄 Nueva URL de Cloudinary:', cloudinaryUrl);
    }
    res.json({
      success: true,
      message: req.file ? 'Documento actualizado exitosamente en Cloudinary' : 'Documento actualizado exitosamente',
      cloudinaryUrl: req.file ? cloudinaryUrl : undefined
    });
  } catch (error) {
    console.error('Error actualizando documento:', error);
    res.status(500).json({ success: false, message: 'Error interno del servidor: ' + error.message });
  }
});

// Endpoint para eliminar un documento - Cloudinary
app.delete('/api/documents/:id', verifyToken, async (req, res) => {
  try {
    const docId = req.params.id;
    const connection = await createConnection();

    // Verificar que el documento existe
    const [existingDoc] = await connection.execute(
      'SELECT * FROM documents WHERE id = ?',
      [docId]
    );

    if (existingDoc.length === 0) {
      await connection.end();
      return res.status(404).json({ success: false, message: 'Documento no encontrado' });
    }

    const doc = existingDoc[0];

    // Eliminar de Cloudinary si es una URL de Cloudinary
    if (doc.filename && doc.filename.includes('cloudinary.com')) {
      try {
        const publicId = extractPublicIdFromUrl(doc.filename);
        if (publicId) {
          await deleteDocumentFromCloudinary(publicId, 'raw');
          console.log('🗑️ Documento eliminado de Cloudinary');
        }
      } catch (cloudinaryError) {
        console.warn('⚠️ No se pudo eliminar de Cloudinary (continuando con eliminación de BD):', cloudinaryError.message);
      }
    }

    // Eliminar targets primero (por las foreign keys)
    await connection.execute('DELETE FROM document_targets WHERE document_id = ?', [docId]);

    // Eliminar el documento de la BD
    await connection.execute('DELETE FROM documents WHERE id = ?', [docId]);

    await connection.end();
    res.json({ success: true, message: 'Documento eliminado exitosamente' });
  } catch (error) {
    console.error('Error eliminando documento:', error);
    res.status(500).json({ success: false, message: 'Error interno del servidor: ' + error.message });
  }
});


// === RUTAS DE PREFERENCIAS DE USUARIO ===
// Obtener preferencias del usuario
app.get('/api/user-preferences', verifyToken, async (req, res) => {
  try {
    const connection = await createConnection();

    const [rows] = await connection.execute(
      'SELECT theme, color_scheme, font_size, font_family, spacing, animations, background_type, background_image IS NOT NULL AS has_background_image, background_color FROM user_preferences WHERE user_id = ?',
      [req.user.id]
    );

    await connection.end();

    if (rows.length === 0) {
      // Si no hay preferencias, crear las por defecto
      const defaultPreferences = {
        theme: 'dark',
        color_scheme: 'default',
        font_size: 'medium',
        font_family: 'inter',
        spacing: 'normal',
        animations: 'enabled',
        background_type: 'color',
        has_background_image: false,
        background_color: 'default'
      };

      // Crear preferencias por defecto
      const insertConnection = await createConnection();
      await insertConnection.execute(
        `INSERT INTO user_preferences (user_id, theme, color_scheme, font_size, font_family, spacing, animations, background_type, background_color)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.user.id, defaultPreferences.theme, defaultPreferences.color_scheme, defaultPreferences.font_size,
        defaultPreferences.font_family, defaultPreferences.spacing, defaultPreferences.animations,
        defaultPreferences.background_type, defaultPreferences.background_color]
      );
      await insertConnection.end();

      return res.json({ success: true, preferences: defaultPreferences });
    }

    res.json({ success: true, preferences: rows[0] });

  } catch (error) {
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// Actualizar preferencias del usuario
app.put('/api/user-preferences', verifyToken, async (req, res) => {
  try {
    const {
      theme,
      color_scheme,
      font_size,
      font_family,
      spacing,
      animations,
      background_type,
      background_color
    } = req.body;

    const connection = await createConnection();

    // Verificar si el usuario ya tiene preferencias
    const [existing] = await connection.execute(
      'SELECT id FROM user_preferences WHERE user_id = ?',
      [req.user.id]
    );

    if (existing.length > 0) {
      // Si se selecciona color sólido, limpiar la imagen de fondo
      if (background_type === 'color') {
        await connection.execute(
          `UPDATE user_preferences 
           SET theme = ?, color_scheme = ?, font_size = ?, font_family = ?, spacing = ?, animations = ?,
               background_type = ?, background_color = ?, background_image = NULL
           WHERE user_id = ?`,
          [theme, color_scheme, font_size, font_family, spacing, animations,
            background_type, background_color, req.user.id]
        );
      } else {
        // Mantener la imagen existente si no se especifica lo contrario
        await connection.execute(
          `UPDATE user_preferences 
           SET theme = ?, color_scheme = ?, font_size = ?, font_family = ?, spacing = ?, animations = ?,
               background_type = ?, background_color = ?
           WHERE user_id = ?`,
          [theme, color_scheme, font_size, font_family, spacing, animations,
            background_type, background_color, req.user.id]
        );
      }
    } else {
      // Crear nuevas preferencias
      await connection.execute(
        `INSERT INTO user_preferences (user_id, theme, color_scheme, font_size, font_family, spacing, animations, background_type, background_color)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.user.id, theme, color_scheme, font_size, font_family, spacing, animations,
          background_type, background_color]
      );
    }

    await connection.end();

    res.json({
      success: true,
      message: 'Preferencias actualizadas exitosamente',
      preferences: {
        theme,
        color_scheme,
        font_size,
        font_family,
        spacing,
        animations,
        background_type,
        background_color
      }
    });

  } catch (error) {
    console.error('Error al actualizar preferencias:', error);
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// Endpoint para subir imagen de fondo
app.put('/api/user-preferences/background-image', verifyToken, backgroundImageUpload.single('background_image'), async (req, res) => {
  try {
    console.log('Intentando subir imagen de fondo para usuario:', req.user.id);

    if (!req.file) {
      console.log('No se recibió archivo');
      return res.status(400).json({ success: false, message: 'No se envió ninguna imagen.' });
    }

    console.log('Archivo recibido:', {
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size
    });

    const connection = await createConnection();

    // Verificar si el usuario ya tiene preferencias
    const [existing] = await connection.execute(
      'SELECT id FROM user_preferences WHERE user_id = ?',
      [req.user.id]
    );

    if (existing.length > 0) {
      // Actualizar preferencias existentes
      console.log('Actualizando preferencias existentes');
      await connection.execute(
        'UPDATE user_preferences SET background_image = ?, background_type = ? WHERE user_id = ?',
        [req.file.buffer, 'image', req.user.id]
      );
    } else {
      // Crear nuevas preferencias con imagen de fondo
      console.log('Creando nuevas preferencias con imagen');
      await connection.execute(
        `INSERT INTO user_preferences (user_id, theme, color_scheme, font_size, font_family, spacing, animations, background_type, background_image, background_color)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.user.id, 'dark', 'default', 'medium', 'inter', 'normal', 'enabled', 'image', req.file.buffer, 'default']
      );
    }

    await connection.end();
    console.log('Imagen de fondo actualizada exitosamente');
    res.json({ success: true, message: 'Imagen de fondo actualizada exitosamente' });
  } catch (error) {
    console.error('Error al subir imagen de fondo:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor',
      error: error.message
    });
  }
});

// Endpoint para obtener imagen de fondo
app.get('/api/user-preferences/background-image', verifyToken, async (req, res) => {
  console.log('=== ENDPOINT BACKGROUND-IMAGE LLAMADO ===');
  console.log('Usuario:', req.user);
  try {
    const connection = await createConnection();
    const [rows] = await connection.execute(
      'SELECT background_image FROM user_preferences WHERE user_id = ?',
      [req.user.id]
    );
    await connection.end();

    if (rows.length === 0 || !rows[0].background_image) {
      return res.status(404).json({ success: false, message: 'No hay imagen de fondo' });
    }

    res.set('Content-Type', 'image/jpeg');
    res.send(rows[0].background_image);
  } catch (error) {
    console.error('Error al obtener imagen de fondo:', error);
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// Endpoint para eliminar imagen de fondo
app.delete('/api/user-preferences/background-image', verifyToken, async (req, res) => {
  try {
    const connection = await createConnection();

    await connection.execute(
      'UPDATE user_preferences SET background_image = NULL, background_type = ? WHERE user_id = ?',
      ['color', req.user.id]
    );

    await connection.end();
    res.json({ success: true, message: 'Imagen de fondo eliminada exitosamente' });
  } catch (error) {
    console.error('Error al eliminar imagen de fondo:', error);
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// Resetear preferencias a valores por defecto
app.post('/api/user-preferences/reset', verifyToken, async (req, res) => {
  try {
    const connection = await createConnection();

    await connection.execute(
      `UPDATE user_preferences 
       SET theme = 'dark', color_scheme = 'default', font_size = 'medium', 
           font_family = 'inter', spacing = 'normal', animations = 'enabled',
           background_type = 'color', background_image = NULL, background_color = 'default'
       WHERE user_id = ?`,
      [req.user.id]
    );

    await connection.end();

    res.json({
      success: true,
      message: 'Preferencias reseteadas a valores por defecto',
      preferences: {
        theme: 'dark',
        color_scheme: 'default',
        font_size: 'medium',
        font_family: 'inter',
        spacing: 'normal',
        animations: 'enabled',
        background_type: 'color',
        background_image: null,
        background_color: 'default'
      }
    });

  } catch (error) {
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// Endpoint para subir imagen de fondo
app.put('/api/user-preferences/background-image', verifyToken, updateBackgroundImage);
// Endpoint para obtener imagen de fondo
app.get('/api/user-preferences/background-image', verifyToken, getBackgroundImage);

// === RUTAS DE NOTIFICACIONES ===
// Obtener notificaciones del usuario autenticado
app.get('/api/notifications', verifyToken, async (req, res) => {
  try {
    const connection = await createConnection();
    const [rows] = await connection.execute(
      'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC',
      [req.user.id]
    );
    await connection.end();
    res.json({ success: true, notifications: rows });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error al obtener notificaciones' });
  }
});

// Marcar notificación como leída
app.post('/api/notifications/:id/read', verifyToken, async (req, res) => {
  try {
    const connection = await createConnection();
    await connection.execute('UPDATE notifications SET is_read = 1 WHERE id = ?', [req.params.id]);
    await connection.end();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error al marcar como leída' });
  }
});

// Obtener cantidad de no leídas
app.get('/api/notifications/unread/count', verifyToken, async (req, res) => {
  console.log('=== ENDPOINT NOTIFICATIONS COUNT LLAMADO ===');
  console.log('Usuario:', req.user);
  try {
    const connection = await createConnection();
    const [rows] = await connection.execute(
      'SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0',
      [req.user.id]
    );
    await connection.end();
    res.json({ success: true, count: rows[0]?.count || 0 });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error al contar no leídas' });
  }
});

// Ruta de prueba (compatible con versiones antiguas)
app.get('/api/test', function (req, res) {
  res.json({ message: 'Backend funcionando correctamente' });
});

// Contraseña bcrypt o texto plano legacy (usuarios antiguos)
function verifyUserPassword(plainPassword, storedPassword) {
  if (!storedPassword) return Promise.resolve(false);
  var stored = String(storedPassword);
  var isBcrypt =
    stored.startsWith('$2a$') ||
    stored.startsWith('$2b$') ||
    stored.startsWith('$2y$');
  if (isBcrypt) {
    return bcrypt.compare(plainPassword, stored);
  }
  return Promise.resolve(plainPassword === stored);
}

// Ruta de login (compatible con versiones antiguas)
app.post('/api/login', function (req, res) {
  var email = String(req.body.email || '').trim().toLowerCase();
  var password = req.body.password;

  // Validaciones básicas
  if (!email || !password) {
    return res.status(400).json({
      success: false,
      message: 'Email y contraseña son requeridos'
    });
  }

  var connectionRef = null;

  // Conectar a la base de datos
  createConnection()
    .then(function (connection) {
      connectionRef = connection;
      // Buscar usuario por email (sin distinguir mayúsculas)
      return connection.execute(
        'SELECT id, nombre, email, password, rol, activo FROM usuarios WHERE LOWER(TRIM(email)) = ?',
        [email]
      );
    })
    .then(function (results) {
      var users = results[0];

      if (users.length === 0) {
        if (connectionRef) connectionRef.end();
        return res.status(401).json({
          success: false,
          message: 'Email o contraseña incorrectos'
        });
      }

      var user = users[0];

      // Verificar si el usuario está activo
      if (!user.activo) {
        if (connectionRef) connectionRef.end();
        return res.status(403).json({
          success: false,
          message: 'Usuario desactivado'
        });
      }

      // Verificar contraseña
      return verifyUserPassword(password, user.password)
        .then(function (isValidPassword) {
          if (connectionRef) connectionRef.end();
          if (!isValidPassword) {
            return res.status(401).json({
              success: false,
              message: 'Email o contraseña incorrectos'
            });
          }

          // Crear token con id, email, rol y nombre
          var token = jwt.sign(
            {
              id: user.id,
              email: user.email,
              rol: user.rol,
              nombre: user.nombre
            },
            JWT_SECRET,
            { expiresIn: '24h' }
          );

          // Quitar contraseña de la respuesta
          var userWithoutPassword = {
            id: user.id,
            nombre: user.nombre,
            email: user.email,
            rol: user.rol,
            activo: user.activo
          };

          return res.json({
            success: true,
            message: 'Login exitoso',
            user: userWithoutPassword,
            token: token
          });
        });
    })
    .catch(function (error) {
      if (connectionRef) connectionRef.end().catch(function () {});
      console.error('Error en login:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    });
});

// Ruta de registro
app.post('/api/register', async (req, res) => {
  try {
    const { nombre, email, password, cargo_id, admin_asignado_id, organizacion_id } = req.body;

    // Validaciones básicas
    if (!nombre || !email || !password || !cargo_id) {
      return res.status(400).json({
        success: false,
        message: 'Todos los campos son requeridos'
      });
    }

    // Validar formato del nombre
    const validateName = (name) => {
      // Verificar que no sea solo números
      if (/^\d+$/.test(name.trim())) {
        return 'El nombre no puede ser solo números';
      }

      // Verificar que tenga al menos 2 palabras (nombre y apellido)
      const words = name.trim().split(/\s+/);
      if (words.length < 2) {
        return 'Debe incluir nombre y apellido';
      }

      // Verificar que cada palabra tenga al menos 2 caracteres
      for (const word of words) {
        if (word.length < 2) {
          return 'Cada nombre debe tener al menos 2 caracteres';
        }
      }

      // Verificar que contenga solo letras, espacios y algunos caracteres especiales
      if (!/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ\s'-]+$/.test(name.trim())) {
        return 'El nombre solo puede contener letras, espacios, guiones y apostrofes';
      }

      return null; // Válido
    };

    const nameError = validateName(nombre);
    if (nameError) {
      return res.status(400).json({
        success: false,
        message: nameError
      });
    }

    // Validar formato de email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: 'Formato de email inválido'
      });
    }

    // Validar contraseña con requisitos específicos
    const validatePassword = (password) => {
      const errors = [];

      if (password.length < 8) {
        errors.push('mínimo 8 caracteres');
      }

      if (!/[A-Z]/.test(password)) {
        errors.push('al menos una mayúscula');
      }

      if (!/[a-z]/.test(password)) {
        errors.push('al menos una minúscula');
      }

      if (!/\d/.test(password)) {
        errors.push('al menos un número');
      }

      return errors;
    };

    const passwordErrors = validatePassword(password);
    if (passwordErrors.length > 0) {
      return res.status(400).json({
        success: false,
        message: `La contraseña debe tener: ${passwordErrors.join(', ')}`
      });
    }

    // Conectar a la base de datos
    const connection = await createConnection();

    // Verificar si el email ya existe
    const [existingUser] = await connection.execute(
      'SELECT id FROM usuarios WHERE email = ?',
      [email]
    );

    if (existingUser.length > 0) {
      await connection.end();
      return res.status(400).json({
        success: false,
        message: 'El email ya está registrado'
      });
    }

    // Verificar que el cargo existe
    const [cargo] = await connection.execute(
      'SELECT id, nombre FROM cargos WHERE id = ?',
      [cargo_id]
    );

    if (cargo.length === 0) {
      await connection.end();
      return res.status(400).json({
        success: false,
        message: 'Cargo no válido o inactivo'
      });
    }

    // Encriptar contraseña
    const hashedPassword = await bcrypt.hash(password, 10);

    // Verificar admin asignado si se proporciona
    if (admin_asignado_id) {
      const [adminRows] = await connection.execute(
        `SELECT id, rol_detallado, rol FROM usuarios 
         WHERE id = ? 
         AND (rol_detallado IN ('Admin', 'Administrador', 'SuperAdmin') OR rol IN ('Admin', 'Administrador', 'SuperAdmin'))`,
        [admin_asignado_id]
      );
      if (adminRows.length === 0) {
        await connection.end();
        return res.status(400).json({
          success: false,
          message: 'El Admin asignado no existe o no tiene permisos de Admin'
        });
      }
    }

    // Verificar organización si se proporciona
    if (organizacion_id) {
      const [orgRows] = await connection.execute(
        'SELECT id FROM organizaciones WHERE id = ? AND activa = 1',
        [organizacion_id]
      );
      if (orgRows.length === 0) {
        await connection.end();
        return res.status(400).json({
          success: false,
          message: 'La organización no existe o está inactiva'
        });
      }
    }

    // Determinar rol detallado basado en el cargo
    const cargoNombre = cargo[0].nombre;
    const rolesAdmin = ['Admin', 'Administrador', 'SuperAdmin', 'Admin del Sistema'];
    const rolDetallado = rolesAdmin.includes(cargoNombre) ? cargoNombre : 'Empleado';

    // Insertar usuario
    const [result] = await connection.execute(
      'INSERT INTO usuarios (nombre, email, password, rol, cargo_id, admin_asignado_id, organizacion_id, rol_detallado, activo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [nombre, email, hashedPassword, cargoNombre, cargo_id, admin_asignado_id || null, organizacion_id || null, rolDetallado, true]
    );

    await connection.end();

    res.status(201).json({
      success: true,
      message: 'Usuario registrado exitosamente',
      userId: result.insertId
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});

// NUEVAS RUTAS PARA GESTIÓN DE USUARIOS

// Obtener todos los usuarios
// Endpoint para obtener admins disponibles
app.get('/api/users/admins', async (req, res) => {
  try {
    const connection = await createConnection();
    const [admins] = await connection.execute(
      `SELECT id, nombre, email FROM usuarios 
       WHERE (rol_detallado IN ('Admin', 'Administrador', 'SuperAdmin') OR rol IN ('Admin', 'Administrador', 'SuperAdmin')) AND activo = 1
       ORDER BY nombre`
    );
    await connection.end();
    res.json({ success: true, admins });
  } catch (error) {
    console.error('Error obteniendo admins:', error);
    res.status(500).json({ success: false, message: 'Error al obtener admins' });
  }
});

// Endpoint para obtener organizaciones
app.get('/api/organizaciones', async (req, res) => {
  try {
    const connection = await createConnection();
    const [organizaciones] = await connection.execute(
      `SELECT id, nombre, descripcion FROM organizaciones 
       WHERE activa = 1
       ORDER BY nombre`
    );
    await connection.end();
    res.json({ success: true, organizaciones });
  } catch (error) {
    console.error('Error obteniendo organizaciones:', error);
    res.status(500).json({ success: false, message: 'Error al obtener organizaciones' });
  }
});

app.get('/api/users', verifyToken, async (req, res) => {
  try {
    const connection = await createConnection();

    // Verificar rol del usuario
    const [userRows] = await connection.execute(
      'SELECT id, rol_detallado, rol FROM usuarios WHERE id = ?',
      [req.user.id]
    );

    if (userRows.length === 0) {
      await connection.end();
      return res.status(401).json({ success: false, message: 'Usuario no encontrado' });
    }

    const userRol = userRows[0].rol;
    const userRolDetallado = userRows[0].rol_detallado;
    const userId = userRows[0].id;

    // Verificar permisos robustamente
    const isSuperAdmin = userRol === 'SuperAdmin' || userRolDetallado === 'SuperAdmin';
    const isAdmin = userRol === 'Admin' || userRol === 'Administrador' || userRolDetallado === 'Admin' || userRolDetallado === 'Administrador';

    let users = [];

    if (isSuperAdmin) {
      // SuperAdmin ve todos los usuarios
      const [allUsers] = await connection.execute(
        `SELECT u.id, u.nombre, u.email, u.rol, u.rol_detallado, u.activo, u.admin_asignado_id, u.organizacion_id,
                u.cargo_id, cg.nombre AS cargo_nombre
         FROM usuarios u
         LEFT JOIN cargos cg ON u.cargo_id = cg.id
         ORDER BY u.nombre`
      );
      users = allUsers;
    } else if (isAdmin) {
      // Admin/SuperAdmin ve: sus empleados asignados + usuarios sin admin asignado + todos si es SuperAdmin (pero SuperAdmin cae arriba si rol es exacto)
      console.log('⚡ [API/USERS] Admin requesting users. ID:', userId);
      const [adminUsers] = await connection.execute(
        `SELECT u.id, u.nombre, u.email, u.rol, u.rol_detallado, u.activo, u.admin_asignado_id, u.organizacion_id,
                u.cargo_id, cg.nombre AS cargo_nombre
         FROM usuarios u
         LEFT JOIN cargos cg ON u.cargo_id = cg.id
         WHERE u.admin_asignado_id = ? 
            OR u.id = ?
            OR (u.admin_asignado_id IS NULL AND (u.rol_detallado = 'Empleado' OR u.rol_detallado IS NULL))
         ORDER BY u.nombre`,
        [userId, userId]
      );
      console.log('⚡ [API/USERS] Admin found users count:', adminUsers.length);
      users = adminUsers;
    } else {
      // Empleados no pueden ver otros usuarios (o solo su propio perfil)
      const [ownUser] = await connection.execute(
        `SELECT u.id, u.nombre, u.email, u.rol, u.rol_detallado, u.activo, u.admin_asignado_id, u.organizacion_id,
                u.cargo_id, cg.nombre AS cargo_nombre
         FROM usuarios u
         LEFT JOIN cargos cg ON u.cargo_id = cg.id
         WHERE u.id = ?`,
        [userId]
      );
      users = ownUser;
    }

    await connection.end();

    res.json({
      success: true,
      users: users
    });

  } catch (error) {
    console.error('Error obteniendo usuarios:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});

// Actualizar usuario
app.put('/api/users/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { nombre, email, rol, activo, admin_asignado_id, organizacion_id } = req.body;

    // Validaciones básicas
    if (!nombre || !email || !rol) {
      return res.status(400).json({
        success: false,
        message: 'Nombre, email y rol son requeridos'
      });
    }

    // Validar formato de email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: 'Formato de email inválido'
      });
    }

    const connection = await createConnection();

    // Verificar si el email ya existe en otro usuario
    const [existingUser] = await connection.execute(
      'SELECT id FROM usuarios WHERE email = ? AND id != ?',
      [email, id]
    );

    if (existingUser.length > 0) {
      await connection.end();
      return res.status(400).json({
        success: false,
        message: 'El email ya está siendo usado por otro usuario'
      });
    }

    if (admin_asignado_id !== undefined && admin_asignado_id !== null && admin_asignado_id !== '') {
      const [adminRows] = await connection.execute(
        `SELECT id, rol_detallado, rol FROM usuarios 
         WHERE id = ? 
         AND (rol_detallado IN ('Admin', 'Administrador', 'SuperAdmin') OR rol IN ('Admin', 'Administrador', 'SuperAdmin'))`,
        [admin_asignado_id]
      );
      if (adminRows.length === 0) {
        await connection.end();
        return res.status(400).json({
          success: false,
          message: 'El Admin asignado no existe o no tiene permisos de Admin'
        });
      }
    }

    // Validar organizacion_id si se proporciona
    if (organizacion_id !== undefined && organizacion_id !== null && organizacion_id !== '') {
      const [orgRows] = await connection.execute(
        'SELECT id FROM organizaciones WHERE id = ? AND activa = 1',
        [organizacion_id]
      );
      if (orgRows.length === 0) {
        await connection.end();
        return res.status(400).json({
          success: false,
          message: 'La organización no existe o está inactiva'
        });
      }
    }

    // Actualizar usuario (incluyendo admin_asignado_id, organizacion_id y sincronizando rol_detallado)
    const [result] = await connection.execute(
      'UPDATE usuarios SET nombre = ?, email = ?, rol = ?, rol_detallado = ?, activo = ?, admin_asignado_id = ?, organizacion_id = ? WHERE id = ?',
      [nombre, email, rol, rol, activo, admin_asignado_id || null, organizacion_id || null, id]
    );

    await connection.end();

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    res.json({
      success: true,
      message: 'Usuario actualizado exitosamente'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});

// Cambiar contraseña de usuario
app.put('/api/users/:id/reset-password', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { newPassword } = req.body;

    // Validar longitud de contraseña
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'La contraseña debe tener al menos 6 caracteres'
      });
    }

    const connection = await createConnection();

    // Encriptar nueva contraseña
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // Actualizar contraseña
    const [result] = await connection.execute(
      'UPDATE usuarios SET password = ? WHERE id = ?',
      [hashedPassword, id]
    );

    await connection.end();

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    res.json({
      success: true,
      message: 'Contraseña actualizada exitosamente'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});

// Cambiar estado del usuario (activar/desactivar)
app.put('/api/users/:id/toggle-status', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { activo } = req.body;

    const connection = await createConnection();

    // Obtener información del usuario antes de actualizar
    const [users] = await connection.execute(
      'SELECT id, nombre, email, activo FROM usuarios WHERE id = ?',
      [id]
    );

    if (users.length === 0) {
      await connection.end();
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    const user = users[0];

    // Prevenir desactivar la cuenta de Admin del Sistema
    if (user.email === 'admin@proyecto.com' || user.nombre === 'Admin del Sistema') {
      // Si se intenta desactivar, bloquear
      if (activo === false || activo === 0) {
        await connection.end();
        return res.status(403).json({
          success: false,
          message: 'No se puede desactivar la cuenta de administrador del sistema'
        });
      }
      // Si ya está activo y se intenta activar, permitir (aunque ya esté activo)
    }

    // Actualizar estado del usuario
    const [result] = await connection.execute(
      'UPDATE usuarios SET activo = ? WHERE id = ?',
      [activo, id]
    );

    await connection.end();

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    res.json({
      success: true,
      message: `Usuario ${activo ? 'activado' : 'desactivado'} exitosamente`
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});

// Ruta para obtener perfil de usuario
app.get('/api/profile/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;

    const connection = await createConnection();

    const [users] = await connection.execute(
      'SELECT id, nombre, email, rol, activo FROM usuarios WHERE id = ?',
      [id]
    );

    await connection.end();

    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    res.json({
      success: true,
      user: users[0]
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});

// server.js (continuación - agregar rutas de cursos y evaluaciones)

// Carpetas de cursos (listar / crear)
app.get('/api/course-folders', verifyToken, async (req, res) => {
  try {
    const connection = await createConnection();
    const [rows] = await connection.execute(
      'SELECT id, nombre, sort_order FROM course_folders ORDER BY sort_order ASC, nombre ASC'
    );
    await connection.end();
    res.json({ success: true, folders: rows });
  } catch (error) {
    console.error('GET /api/course-folders:', error);
    res.status(500).json({ success: false, message: 'Error al listar carpetas' });
  }
});

app.post('/api/course-folders', verifyToken, async (req, res) => {
  try {
    const nombre = req.body.nombre != null ? String(req.body.nombre).trim() : '';
    if (!nombre) {
      return res.status(400).json({ success: false, message: 'Nombre de carpeta requerido' });
    }

    const connection = await createConnection();
    const [userRows] = await connection.execute(
      'SELECT rol_detallado, rol FROM usuarios WHERE id = ?',
      [req.user.id]
    );
    const r = userRows[0];
    const puedeCrear = r && (
      r.rol_detallado === 'SuperAdmin' || r.rol === 'SuperAdmin' ||
      r.rol_detallado === 'Admin' || r.rol_detallado === 'Administrador' ||
      r.rol === 'Admin' || r.rol === 'Administrador'
    );
    if (!puedeCrear) {
      await connection.end();
      return res.status(403).json({ success: false, message: 'Sin permiso para crear carpetas' });
    }

    const [result] = await connection.execute(
      'INSERT INTO course_folders (nombre, sort_order) VALUES (?, 0)',
      [nombre]
    );
    await connection.end();
    res.status(201).json({
      success: true,
      folder: { id: result.insertId, nombre, sort_order: 0 }
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ success: false, message: 'Ya existe una carpeta con ese nombre' });
    }
    console.error('POST /api/course-folders:', error);
    res.status(500).json({ success: false, message: 'Error al crear carpeta' });
  }
});

app.delete('/api/course-folders/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const connection = await createConnection();
    const [userRows] = await connection.execute(
      'SELECT rol_detallado, rol FROM usuarios WHERE id = ?',
      [req.user.id]
    );
    const r = userRows[0];
    const puedeBorrar = r && (
      r.rol_detallado === 'SuperAdmin' || r.rol === 'SuperAdmin' ||
      r.rol_detallado === 'Admin' || r.rol_detallado === 'Administrador' ||
      r.rol === 'Admin' || r.rol === 'Administrador'
    );
    if (!puedeBorrar) {
      await connection.end();
      return res.status(403).json({ success: false, message: 'Sin permiso para eliminar carpetas' });
    }

    await connection.execute('DELETE FROM course_folders WHERE id = ?', [id]);
    await connection.end();
    res.json({ success: true, message: 'Carpeta eliminada exitosamente' });
  } catch (error) {
    console.error('DELETE /api/course-folders:', error);
    res.status(500).json({ success: false, message: 'Error al eliminar carpeta' });
  }
});


// RUTA: Crear curso con evaluación (almacenamiento en Cloudinary para videos MP4) + adjunto PDF/Word + carpeta
app.post('/api/courses', verifyToken, courseCreationUploadMiddleware, async (req, res) => {
  try {
    // CAMBIO: Ahora recibimos cargoIds (array) en lugar de cargoId (único)
    const { title, description, videoUrl, cargoIds, attempts = 1, timeLimit = 30, folderId: folderIdRaw } = req.body;
    let finalVideoUrl = videoUrl;

    const videoFile = req.files?.videoFile?.[0];
    const attachmentFile = req.files?.courseAttachment?.[0];

    let attachmentUrl = null;
    let attachmentName = null;
    let attachmentMimetype = null;

    // Si se subió un archivo de video MP4, subirlo a Cloudinary (igual que documentos)
    if (videoFile) {
      // Verificar si es un video MP4
      if (videoFile.mimetype === 'video/mp4' || videoFile.originalname.toLowerCase().endsWith('.mp4')) {
        const fileSizeMB = videoFile.size / (1024 * 1024);
        const maxSizeMB = 100; // Límite del plan gratuito de Cloudinary

        console.log('☁️ Subiendo video MP4 a Cloudinary...');
        console.log('📊 Tamaño del archivo:', fileSizeMB.toFixed(2), 'MB');
        console.log('📏 Límite máximo:', maxSizeMB, 'MB (plan gratuito de Cloudinary)');

        // Validar tamaño antes de subir
        if (fileSizeMB > maxSizeMB) {
          return res.status(400).json({
            success: false,
            message: `El archivo de video es demasiado grande (${fileSizeMB.toFixed(2)} MB). El tamaño máximo permitido es ${maxSizeMB} MB para el plan gratuito de Cloudinary. Por favor, reduce el tamaño del video o actualiza tu plan de Cloudinary.`
          });
        }

        // Subir a Cloudinary (igual que documentos)
        try {
          const cloudinaryResult = await uploadDocumentToCloudinary(
            videoFile.buffer,
            videoFile.originalname,
            videoFile.mimetype
          );
          finalVideoUrl = cloudinaryResult.url;
          console.log('✅ Video MP4 subido exitosamente a Cloudinary');
          console.log('📄 URL de Cloudinary:', cloudinaryResult.url);
        } catch (cloudinaryError) {
          console.error('❌ Error subiendo video a Cloudinary:', cloudinaryError);

          // Si el error es por tamaño de archivo, mostrar mensaje claro
          if (cloudinaryError.message && cloudinaryError.message.includes('File size too large')) {
            return res.status(400).json({
              success: false,
              message: `El archivo de video es demasiado grande (${fileSizeMB.toFixed(2)} MB). El tamaño máximo permitido es ${maxSizeMB} MB para el plan gratuito de Cloudinary. Por favor, reduce el tamaño del video o actualiza tu plan de Cloudinary.`
            });
          }

          // Para otros errores, lanzar el error
          throw new Error('Error al subir video a Cloudinary: ' + cloudinaryError.message);
        }
      } else {
        // Para otros tipos de video, guardar localmente (compatibilidad)
        const fs = require('fs');
        if (!fs.existsSync(videosDir)) {
          fs.mkdirSync(videosDir, { recursive: true });
        }
        const filename = Date.now() + '-' + videoFile.fieldname + path.extname(videoFile.originalname);
        const filepath = path.join(videosDir, filename);
        fs.writeFileSync(filepath, videoFile.buffer);
        finalVideoUrl = `/uploads/videos/${filename}`;
        console.log('✅ Video guardado localmente:', finalVideoUrl);
      }
    }

    if (attachmentFile) {
      const attMaxMB = 25;
      const attSizeMB = attachmentFile.size / (1024 * 1024);
      if (attSizeMB > attMaxMB) {
        return res.status(400).json({
          success: false,
          message: `El documento adjunto no puede superar ${attMaxMB} MB`
        });
      }
      try {
        const cr = await uploadDocumentToCloudinary(
          attachmentFile.buffer,
          attachmentFile.originalname,
          attachmentFile.mimetype
        );
        attachmentUrl = cr.url;
        attachmentName = attachmentFile.originalname;
        attachmentMimetype = attachmentFile.mimetype;
      } catch (attErr) {
        console.error('❌ Error subiendo adjunto del curso:', attErr);
        return res.status(500).json({
          success: false,
          message: 'Error al subir el documento adjunto: ' + attErr.message
        });
      }
    }

    // Procesar evaluation como JSON
    let evaluation = [];
    try {
      evaluation = req.body.evaluation ? JSON.parse(req.body.evaluation) : [];
    } catch (err) {
      return res.status(400).json({ success: false, message: 'Error al procesar las preguntas de evaluación.' });
    }

    const connection = await createConnection();

    // CAMBIO: Procesar múltiples IDs de cargos
    const idsArr = Array.isArray(cargoIds) ? cargoIds : JSON.parse(cargoIds || '[]');

    if (idsArr.length === 0) {
      await connection.end();
      return res.status(400).json({
        success: false,
        message: 'Debes seleccionar al menos un cargo'
      });
    }

    let folderId = null;
    if (folderIdRaw !== undefined && folderIdRaw !== null && String(folderIdRaw).trim() !== '') {
      const n = parseInt(folderIdRaw, 10);
      if (Number.isFinite(n) && n > 0) folderId = n;
    }
    if (folderId) {
      const [fk] = await connection.execute('SELECT id FROM course_folders WHERE id = ?', [folderId]);
      if (fk.length === 0) {
        await connection.end();
        return res.status(400).json({ success: false, message: 'La carpeta seleccionada no existe' });
      }
    }

    // Verificar si el usuario es SuperAdmin
    const [userRows] = await connection.execute(
      'SELECT rol_detallado, rol FROM usuarios WHERE id = ?',
      [req.user.id]
    );
    const esSuperAdmin = userRows.length > 0 &&
      (userRows[0].rol_detallado === 'SuperAdmin' || userRows[0].rol === 'SuperAdmin');

    if (esSuperAdmin) {
      // SuperAdmin puede crear curso directamente
      // CAMBIO: Ya no guardamos el nombre del cargo en 'role', dejamos NULL o 'Múltiple'
      const [result] = await connection.execute(
        `INSERT INTO courses (title, description, video_url, role, attempts, time_limit, folder_id, attachment_url, attachment_name, attachment_mimetype)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [title, description, finalVideoUrl, null, attempts, timeLimit, folderId, attachmentUrl, attachmentName, attachmentMimetype]
      );

      const courseId = result.insertId;

      // CAMBIO: Insertar relaciones en course_targets
      for (const cId of idsArr) {
        await connection.execute(
          `INSERT INTO course_targets (course_id, cargo_id) VALUES (?, ?)`,
          [courseId, cId]
        );
      }

      // Insertar preguntas si existen
      for (const q of evaluation) {
        const { question, options, correctIndex } = q;
        if (!question || !options || options.length !== 4 || correctIndex < 0 || correctIndex > 3) continue;

        await connection.execute(
          `INSERT INTO questions (course_id, question, option_1, option_2, option_3, option_4, correct_index)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [courseId, question, options[0], options[1], options[2], options[3], correctIndex]
        );
      }

      // CAMBIO: Notificar a usuarios de TODOS los cargos seleccionados
      try {
        const placeholders = idsArr.map(() => '?').join(',');
        const [usersToNotify] = await connection.execute(
          `SELECT DISTINCT id FROM usuarios WHERE cargo_id IN (${placeholders}) AND activo = 1`,
          idsArr
        );

        for (const user of usersToNotify) {
          await connection.execute(
            'INSERT INTO notifications (user_id, message, type, data) VALUES (?, ?, ?, ?)',
            [user.id, `Se ha creado un nuevo curso: ${title}`, 'curso_nuevo', JSON.stringify({ courseId })]
          );
        }
      } catch (notifError) {
        console.warn('⚠️ Error al enviar notificaciones (curso creado exitosamente):', notifError.message);
      }

      await connection.end();

      return res.status(201).json({
        success: true,
        message: 'Curso creado exitosamente',
        courseId,
        cloudinaryUrl: videoFile && finalVideoUrl.includes('cloudinary.com') ? finalVideoUrl : undefined,
        publicId: videoFile && finalVideoUrl.includes('cloudinary.com') ? finalVideoUrl.match(/\/v\d+\/(.+?)(?:\.[^.]+)?$/)?.[1] : undefined
      });
    } else {
      // Admin debe esperar aprobación - crear solicitud
      const descripcion = `Curso: ${title} - Para ${idsArr.length} cargo(s)`;
      const tipoContenido = 'documento'; // Los cursos se tratan como documentos para aprobación

      // Guardar datos del curso en JSON para cuando se apruebe
      const cursoData = JSON.stringify({
        title,
        description,
        videoUrl: finalVideoUrl,
        cargoIds: idsArr,
        attempts,
        timeLimit,
        evaluation,
        folderId,
        attachmentUrl,
        attachmentName,
        attachmentMimetype
      });

      await connection.execute(
        `INSERT INTO solicitudes_de_carga 
         (usuario_id, tipo_contenido, archivo_url, archivo_nombre, descripcion, estado, visible)
         VALUES (?, ?, ?, ?, ?, 'pendiente', 0)`,
        [
          req.user.id,
          tipoContenido,
          finalVideoUrl,
          `curso_${title}.json`,
          descripcion + ' | DATOS: ' + cursoData
        ]
      );

      // Notificar a SuperAdmins
      const [superAdmins] = await connection.execute(
        "SELECT id FROM usuarios WHERE (rol_detallado = 'SuperAdmin' OR rol = 'SuperAdmin') AND activo = 1"
      );

      for (const superAdmin of superAdmins) {
        await connection.execute(
          `INSERT INTO mensajes_chat (de_usuario_id, para_usuario_id, mensaje, tipo, leido)
           VALUES (?, ?, ?, 'notificacion', 0)`,
          [
            req.user.id,
            superAdmin.id,
            `Nuevo curso pendiente de aprobación: ${title}`
          ]
        );
        // También insertar en la tabla de notificaciones para la campana de la UI
        await connection.execute(
          `INSERT INTO notifications (user_id, message, type, data)
           VALUES (?, ?, ?, ?)`,
          [
            superAdmin.id,
            `Nuevo curso pendiente de aprobación: ${title}`,
            'nueva_solicitud',
            JSON.stringify({ requesterId: req.user.id, type: 'curso', title })
          ]
        );
      }

      await connection.end();
      return res.status(201).json({
        success: true,
        message: 'Curso enviado para aprobación. El SuperAdmin lo revisará antes de publicarlo.',
        pendiente_aprobacion: true
      });
    }
  } catch (error) {
    console.error('❌ === ERROR AL CREAR CURSO ===');
    console.error('💥 Error:', error.message);
    console.error('📚 Stack:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Error interno al crear curso: ' + error.message,
      error: error.message
    });
  }
});

// RUTA: Obtener cursos (puede filtrar por cargo_id del usuario opcionalmente)
app.get('/api/courses', verifyToken, async (req, res) => {
  try {
    const { rol } = req.query;
    console.log('=== CARGANDO CURSOS ===');
    console.log('Rol solicitado:', rol);
    console.log('Usuario:', req.user);

    const connection = await createConnection();

    // CAMBIO: Ahora usamos la tabla course_targets para filtrar
    let courses;
    if (rol) {
      // Mismo criterio que progress/all: rol puede venir como JSON ["Cargo"]
      const [cargoInfo] = await connection.execute(
        `SELECT id FROM cargos
         WHERE TRIM(nombre) = TRIM(
           REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(?, '["', ''), '"]', ''), '"', ''), '[', ''), ']', '')
         )
            OR LOWER(TRIM(nombre)) = LOWER(TRIM(
           REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(?, '["', ''), '"]', ''), '"', ''), '[', ''), ']', '')
         ))`,
        [rol, rol]
      );

      if (cargoInfo.length > 0) {
        const cargoIds = cargoInfo.map((r) => r.id);
        const placeholders = cargoIds.map(() => '?').join(', ');
        [courses] = await connection.execute(
          `
          SELECT DISTINCT c.*, GROUP_CONCAT(DISTINCT cg.nombre SEPARATOR ', ') as cargos_nombres,
                 MAX(cf.nombre) AS folder_nombre
          FROM courses c
          INNER JOIN course_targets ct ON c.id = ct.course_id
          INNER JOIN cargos cg ON ct.cargo_id = cg.id
          LEFT JOIN course_folders cf ON c.folder_id = cf.id
          WHERE ct.cargo_id IN (${placeholders})
          GROUP BY c.id
          ORDER BY c.created_at DESC
        `,
          cargoIds
        );
      } else {
        courses = [];
      }
    } else {
      // Sin filtro: traer todos los cursos con sus cargos
      [courses] = await connection.execute(`
        SELECT c.*, GROUP_CONCAT(DISTINCT cg.nombre SEPARATOR ', ') as cargos_nombres,
               MAX(cf.nombre) AS folder_nombre
        FROM courses c
        LEFT JOIN course_targets ct ON c.id = ct.course_id
        LEFT JOIN cargos cg ON ct.cargo_id = cg.id
        LEFT JOIN course_folders cf ON c.folder_id = cf.id
        GROUP BY c.id
        ORDER BY c.created_at DESC
      `);
    }

    console.log('Cursos encontrados en DB:', courses.length);

    // Agrega las preguntas para cada curso
    const formattedCourses = await Promise.all(courses.map(async (course) => {
      const [questions] = await connection.execute(
        `SELECT id, question, option_1, option_2, option_3, option_4, correct_index FROM questions WHERE course_id = ?`,
        [course.id]
      );

      const evaluation = questions.map(q => ({
        id: q.id,
        question: q.question,
        options: [q.option_1, q.option_2, q.option_3, q.option_4],
        correctIndex: q.correct_index
      }));

      return {
        id: course.id,
        title: course.title,
        description: course.description,
        videoUrl: course.video_url,
        role: course.cargos_nombres || 'Sin asignar', // CAMBIO: Ahora mostramos los cargos concatenados
        cargos_nombres: course.cargos_nombres, // Campo adicional para el frontend
        attempts: course.attempts,
        timeLimit: course.time_limit,
        folderId: course.folder_id != null ? course.folder_id : null,
        folderName: course.folder_nombre || null,
        attachmentUrl: course.attachment_url || null,
        attachmentName: course.attachment_name || null,
        attachmentMimetype: course.attachment_mimetype || null,
        evaluation
      };
    }));

    await connection.end();

    console.log('Cursos formateados:', formattedCourses.length);
    console.log('Primer curso:', formattedCourses[0]);

    res.json({ success: true, courses: formattedCourses });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// Asignaciones curso ↔ cargo (ANTES de /api/courses/:id para evitar 404)
app.get('/api/courses/assignments', verifyToken, async (req, res) => {
  let connection;
  try {
    connection = await createConnection();
    const [rows] = await connection.execute(
      `SELECT ct.course_id, ct.cargo_id, c.title AS curso
       FROM course_targets ct
       INNER JOIN courses c ON c.id = ct.course_id`
    );
    await connection.end();
    return res.json({ success: true, assignments: rows });
  } catch (error) {
    if (connection) await connection.end();
    return res.status(500).json({ success: false, message: 'Error al cargar asignaciones' });
  }
});

// RUTA: Obtener preguntas de evaluación por curso
app.get('/api/courses/:id/questions', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const connection = await createConnection();

    const [questions] = await connection.execute(
      `SELECT id, question, option_1, option_2, option_3, option_4, correct_index FROM questions WHERE course_id = ?`,
      [id]
    );

    await connection.end();

    const formatted = questions.map(q => ({
      id: q.id,
      question: q.question,
      options: [q.option_1, q.option_2, q.option_3, q.option_4],
      correctIndex: q.correct_index
    }));

    res.json({ success: true, questions: formatted });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// RUTA: Obtener cargos asignados a un curso (para edición)
app.get('/api/courses/:id/cargos', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const connection = await createConnection();

    const [cargosData] = await connection.execute(
      `SELECT cargo_id FROM course_targets WHERE course_id = ?`,
      [id]
    );

    await connection.end();

    const cargoIds = cargosData.map(row => row.cargo_id);

    res.json({
      success: true,
      cargoIds
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// RUTA: Eliminar un curso
app.delete('/api/courses/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const connection = await createConnection();

    // Obtener el video_url antes de eliminar el curso
    const [courseData] = await connection.execute(
      'SELECT video_url FROM courses WHERE id = ?',
      [id]
    );

    // Eliminar preguntas relacionadas (si hay)
    await connection.execute(`DELETE FROM questions WHERE course_id = ?`, [id]);

    // Eliminar el curso
    const [result] = await connection.execute(`DELETE FROM courses WHERE id = ?`, [id]);

    await connection.end();

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Curso no encontrado' });
    }

    // Eliminar video de Cloudinary si existe
    if (courseData.length > 0 && courseData[0].video_url) {
      const videoUrl = courseData[0].video_url;
      if (videoUrl && videoUrl.includes('cloudinary.com')) {
        try {
          const publicId = extractPublicIdFromUrl(videoUrl);
          if (publicId) {
            await deleteDocumentFromCloudinary(publicId, 'raw');
            console.log('🗑️ Video eliminado de Cloudinary:', publicId);
          }
        } catch (deleteError) {
          console.warn('⚠️ No se pudo eliminar el video de Cloudinary:', deleteError.message);
        }
      }
    }

    res.json({ success: true, message: 'Curso eliminado exitosamente' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// RUTA: Editar curso existente (ACTUALIZADA para múltiples cargos)
app.put('/api/courses/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    // CAMBIO: Ahora recibimos cargoIds (array) en lugar de cargoId
    const { title, description, videoUrl, cargoIds, evaluation = [], attempts, timeLimit, folderId: folderIdBody } = req.body;


    const connection = await createConnection();

    // Obtener el curso existente para usar valores por defecto
    const [existingCourse] = await connection.execute(
      'SELECT * FROM courses WHERE id = ?',
      [id]
    );

    if (existingCourse.length === 0) {
      await connection.end();
      return res.status(404).json({ success: false, message: 'Curso no encontrado' });
    }

    const current = existingCourse[0];

    // Usar valores existentes como fallback si no se proporcionan
    const finalTitle = title || current.title;
    const finalDescription = description || current.description;
    const finalVideoUrl = videoUrl && videoUrl.trim() !== '' ? videoUrl : current.video_url;
    const finalAttempts = attempts || current.attempts;
    const finalTimeLimit = timeLimit || current.time_limit;

    let finalFolderId = current.folder_id;
    if (folderIdBody !== undefined) {
      if (folderIdBody === null || folderIdBody === '') {
        finalFolderId = null;
      } else {
        const n = parseInt(folderIdBody, 10);
        if (Number.isFinite(n) && n > 0) {
          const [fk] = await connection.execute('SELECT id FROM course_folders WHERE id = ?', [n]);
          if (fk.length === 0) {
            await connection.end();
            return res.status(400).json({ success: false, message: 'La carpeta seleccionada no existe' });
          }
          finalFolderId = n;
        } else {
          finalFolderId = null;
        }
      }
    }

    // CAMBIO: Procesar múltiples IDs de cargos
    let idsArr = [];
    if (cargoIds) {
      idsArr = Array.isArray(cargoIds) ? cargoIds : JSON.parse(cargoIds || '[]');
    }

    if (idsArr.length === 0) {
      await connection.end();
      return res.status(400).json({
        success: false,
        message: 'Debes seleccionar al menos un cargo'
      });
    }

    // Actualizar curso (role lo dejamos en NULL ya que usamos course_targets)
    const [updateResult] = await connection.execute(
      `UPDATE courses SET title = ?, description = ?, video_url = ?, role = ?, attempts = ?, time_limit = ?, folder_id = ? WHERE id = ?`,
      [finalTitle, finalDescription, finalVideoUrl, null, finalAttempts, finalTimeLimit, finalFolderId, id]
    );

    if (updateResult.affectedRows === 0) {
      await connection.end();
      return res.status(404).json({ success: false, message: 'Curso no encontrado para actualizar' });
    }

    // CAMBIO: Eliminar relaciones antiguas de course_targets
    await connection.execute(`DELETE FROM course_targets WHERE course_id = ?`, [id]);

    // CAMBIO: Insertar nuevas relaciones
    for (const cId of idsArr) {
      await connection.execute(
        `INSERT INTO course_targets (course_id, cargo_id) VALUES (?, ?)`,
        [id, cId]
      );
    }

    // Eliminar preguntas anteriores
    await connection.execute(`DELETE FROM questions WHERE course_id = ?`, [id]);

    // Insertar nuevas preguntas
    for (const q of evaluation) {
      const { question, options, correctIndex } = q;
      if (!question || options.length !== 4 || correctIndex < 0 || correctIndex > 3) continue;

      await connection.execute(
        `INSERT INTO questions (course_id, question, option_1, option_2, option_3, option_4, correct_index)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, question, options[0], options[1], options[2], options[3], correctIndex]
      );
    }

    await connection.end();

    res.json({
      success: true,
      message: 'Curso actualizado exitosamente',
      updatedCourseId: id
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// Nueva ruta: Guardar progreso del curso
app.post('/api/progress', verifyToken, async (req, res) => {
  const { courseId, videoCompleted, score, total, status, attemptsUsed } = req.body;
  const userId = req.user.id;

  if (!courseId) {
    return res.status(400).json({ success: false, message: 'Falta el ID del curso' });
  }

  let connection;
  try {
    connection = await createConnection();

    // Verificar si ya existe progreso previo
    const [existing] = await connection.execute(
      'SELECT * FROM course_progress WHERE user_id = ? AND course_id = ?',
      [userId, courseId]
    );

    if (existing.length > 0) {
      const prev = existing[0];
      const nextVideoCompleted = videoCompleted ? 1 : (prev.video_completed ? 1 : 0);
      const nextAttempts = Math.max(Number(attemptsUsed) || 0, Number(prev.attempts_used) || 0);
      const nextScore = score !== undefined && score !== null ? score : prev.evaluation_score;
      const nextTotal = total !== undefined && total !== null ? total : prev.evaluation_total;
      const hasEval = nextTotal != null && Number(nextTotal) > 0;
      const nextStatus = hasEval
        ? (status ?? prev.evaluation_status)
        : null;

      await connection.execute(
        `UPDATE course_progress SET 
          video_completed = ?,
          evaluation_score = ?,
          evaluation_total = ?,
          evaluation_status = ?,
          attempts_used = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ? AND course_id = ?`,
        [
          nextVideoCompleted,
          hasEval ? nextScore : null,
          hasEval ? nextTotal : null,
          nextStatus,
          nextAttempts,
          userId,
          courseId,
        ]
      );
    } else {
      const hasEval = total != null && Number(total) > 0;
      await connection.execute(
        `INSERT INTO course_progress 
          (user_id, course_id, video_completed, evaluation_score, evaluation_total, evaluation_status, attempts_used)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          userId,
          courseId,
          videoCompleted ? 1 : 0,
          hasEval ? score : null,
          hasEval ? total : null,
          hasEval ? status : null,
          attemptsUsed || 0,
        ]
      );
    }

    // Log para depuración
    // === NOTIFICAR AL ADMIN SI SE COMPLETA ===
    if (videoCompleted || status === 'aprobado' || status === 'reprobado') {
      const [admins] = await connection.execute(
        "SELECT id FROM usuarios WHERE rol = 'Admin' AND activo = 1"
      );
      const [[userRow]] = await connection.execute('SELECT nombre FROM usuarios WHERE id = ?', [userId]);
      const [[courseRow]] = await connection.execute('SELECT title FROM courses WHERE id = ?', [courseId]);
      for (const admin of admins) {
        // Verificar si ya existe una notificación igual para este admin, usuario y curso
        const [existingNotif] = await connection.execute(
          'SELECT id FROM notifications WHERE user_id = ? AND type = ? AND JSON_EXTRACT(data, "$ .userId") = ? AND JSON_EXTRACT(data, "$ .courseId") = ?',
          [admin.id, 'curso_completado', userId, courseId]
        );
        if (existingNotif.length === 0) {
          await connection.execute(
            'INSERT INTO notifications (user_id, message, type, data) VALUES (?, ?, ?, ?)',
            [admin.id, `El usuario ${userRow.nombre} ha completado o actualizado el curso: ${courseRow.title}`, 'curso_completado', JSON.stringify({ userId, courseId })]
          );
        }
      }
    }

    // Intentar cerrar conexión sin romper todo si falla
    try {
      await connection.end();
    } catch (endError) {
    }

    // Intentar enviar la respuesta JSON
    try {
      return res.json({ success: true, message: 'Progreso guardado correctamente' });
    } catch (jsonErr) {
      return res.status(500).send('Error al enviar respuesta');
    }

  } catch (error) {
    if (connection) {
      try {
        await connection.end();
      } catch (endErr) {
      }
    }
    return res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// Obtener progreso del usuario autenticado
app.get('/api/progress', verifyToken, async (req, res) => {
  const userId = req.user.id;
  let connection;

  try {
    connection = await createConnection();
    const [rows] = await connection.execute(
      `SELECT 
        cp.id,
        cp.course_id,
        cp.video_completed,
        cp.evaluation_score,
        cp.evaluation_total,
        cp.evaluation_status,
        cp.attempts_used,
        cp.updated_at,
        c.title AS course_title
      FROM course_progress cp
      JOIN courses c ON cp.course_id = c.id
      WHERE cp.user_id = ?`,
      [userId]
    );

    // LOG PARA CONSOLA

    await connection.end();
    return res.json({ success: true, progress: rows });
  } catch (error) {
    if (connection) await connection.end();
    return res.status(500).json({ success: false, message: "Error al obtener progreso" });
  }
});

// Normalizar rol guardado como JSON ["Cargo"] → Cargo
function normalizeRolForCargo(rol) {
  if (rol == null) return '';
  return String(rol)
    .replace(/\["/g, '')
    .replace(/"\]/g, '')
    .replace(/"/g, '')
    .replace(/\[/g, '')
    .replace(/\]/g, '')
    .trim();
}

/** Puntuación para elegir la mejor fila cuando hay duplicados (asignado + progreso). */
function progressRowScore(row) {
  if (!row) return 0;
  let s = 0;
  if (row.progress_id != null && Number(row.progress_id) > 0) s += 100;
  if (Number(row.video_completed) === 1) s += 50;
  if (Number(row.attempts_used) > 0) s += 20;
  if (row.evaluation_score != null && row.evaluation_score !== '') s += 15;
  if (row.evaluation_status) s += 10;
  return s;
}

function mergeProgressRows(rows) {
  const map = new Map();
  (rows || []).forEach((r) => {
    const key = `${r.user_id}-${r.course_id}`;
    const prev = map.get(key);
    if (!prev || progressRowScore(r) > progressRowScore(prev)) {
      map.set(key, r);
    }
  });
  return Array.from(map.values());
}

/** Sin registro de actividad = sin empezar; con progress_id o video/intentos = en progreso o completado */
function classifyProgressRowForChart(row) {
  if (!row) return 'sinEmpezar';

  const pid = row.progress_id;
  const hasProgressId = pid != null && pid !== undefined && Number(pid) > 0;
  const videoDone = Number(row.video_completed) === 1;
  const evalTotal = Number(row.evaluation_total) || 0;
  const hasEval = evalTotal > 0;
  const evalStatus = String(row.evaluation_status || '').toLowerCase();
  const hasActivity =
    hasProgressId ||
    Number(row.attempts_used) > 0 ||
    videoDone ||
    (hasEval && row.evaluation_score != null && row.evaluation_score !== '') ||
    evalStatus === 'reprobado' ||
    evalStatus === 'pendiente';

  if (!hasActivity) return 'sinEmpezar';
  if (videoDone && (!hasEval || evalStatus === 'aprobado')) return 'completados';
  return 'enProgreso';
}

function buildChartSummaryForUsers(activeUsers, progressRows, assignments, cargos) {
  const merged = mergeProgressRows(progressRows);
  const progressMap = new Map();
  merged.forEach((r) => {
    progressMap.set(`${r.user_id}-${r.course_id}`, r);
  });

  const summary = [];
  const adminRoles = new Set(['admin', 'administrador', 'superadmin']);

  activeUsers.forEach((user) => {
    const rolClean = normalizeRolForCargo(user.rol).toLowerCase();
    if (adminRoles.has(rolClean)) return;

    const cargoIds = new Set();
    if (user.cargo_id != null && user.cargo_id !== '') {
      cargoIds.add(Number(user.cargo_id));
    }
    const rolName = normalizeRolForCargo(user.rol);
    const cn = String(user.cargo_nombre || '').trim().toLowerCase();

    (cargos || []).forEach((c) => {
      const name = String(c.nombre || '').trim();
      if (rolName && (name === rolName || name.toLowerCase() === rolName.toLowerCase())) {
        cargoIds.add(Number(c.id));
      }
      if (cn && name.toLowerCase() === cn) cargoIds.add(Number(c.id));
    });

    const courseIds = new Set();
    (assignments || []).forEach((a) => {
      if (cargoIds.has(Number(a.cargo_id))) courseIds.add(Number(a.course_id));
    });
    merged.forEach((r) => {
      if (Number(r.user_id) === Number(user.id) && r.course_id != null) {
        courseIds.add(Number(r.course_id));
      }
    });

    let sinEmpezar = 0;
    let enProgreso = 0;
    let completados = 0;

    courseIds.forEach((courseId) => {
      const row = progressMap.get(`${user.id}-${courseId}`);
      const estado = row ? classifyProgressRowForChart(row) : 'sinEmpezar';
      if (estado === 'completados') completados += 1;
      else if (estado === 'enProgreso') enProgreso += 1;
      else sinEmpezar += 1;
    });

    if (courseIds.size > 0) {
      summary.push({
        userId: user.id,
        nombre: user.nombre,
        sinEmpezar,
        enProgreso,
        completados,
        total: courseIds.size,
      });
    }
  });

  return summary;
}

// Obtener progreso de todos los usuarios (solo para administradores)
app.get('/api/progress/all', verifyToken, async (req, res) => {
  const userRol = req.user.rol;
  let connection;

  if (userRol !== 'Admin' && userRol !== 'SuperAdmin' && userRol !== 'Administrador') {
    return res.status(403).json({ success: false, message: 'Acceso denegado. Solo administradores.' });
  }

  try {
    connection = await createConnection();

    const rolExpr = `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(u.rol, ''), '["', ''), '"]', ''), '"', ''), '[', ''), ']', '')`;

    // Todos los cursos del cargo del usuario; LEFT JOIN = progress_id NULL si no empezó
    const [rows] = await connection.execute(
      `SELECT 
         u.id AS user_id,
         u.nombre AS nombre,
         c.id AS course_id,
         c.title AS curso,
         cp.id AS progress_id,
         COALESCE(cp.video_completed, 0) AS video_completed,
         cp.evaluation_score,
         cp.evaluation_total,
         cp.evaluation_status,
         COALESCE(cp.attempts_used, 0) AS attempts_used,
         cp.updated_at
       FROM usuarios u
       INNER JOIN cargos cg ON (
         (u.cargo_id IS NOT NULL AND cg.id = u.cargo_id)
         OR TRIM(cg.nombre) = TRIM(${rolExpr})
         OR LOWER(TRIM(cg.nombre)) = LOWER(TRIM(${rolExpr}))
       )
       INNER JOIN course_targets ct ON ct.cargo_id = cg.id
       INNER JOIN courses c ON c.id = ct.course_id
       LEFT JOIN course_progress cp ON cp.user_id = u.id AND cp.course_id = c.id
       WHERE u.activo = 1
         AND LOWER(TRIM(${rolExpr})) NOT IN ('admin', 'administrador', 'superadmin')

       UNION

       SELECT 
         u.id AS user_id,
         u.nombre AS nombre,
         c.id AS course_id,
         c.title AS curso,
         cp0.id AS progress_id,
         COALESCE(cp0.video_completed, 0) AS video_completed,
         cp0.evaluation_score,
         cp0.evaluation_total,
         cp0.evaluation_status,
         COALESCE(cp0.attempts_used, 0) AS attempts_used,
         cp0.updated_at
       FROM course_progress cp0
       INNER JOIN usuarios u ON u.id = cp0.user_id
       INNER JOIN courses c ON c.id = cp0.course_id
       WHERE u.activo = 1
         AND LOWER(TRIM(${rolExpr})) NOT IN ('admin', 'administrador', 'superadmin')
       ORDER BY nombre ASC, curso ASC`
    );

    const mergedRows = mergeProgressRows(rows);

    const [assignments] = await connection.execute(
      `SELECT ct.course_id, ct.cargo_id, c.title AS curso
       FROM course_targets ct
       INNER JOIN courses c ON c.id = ct.course_id`
    );

    const [activeUsers] = await connection.execute(
      `SELECT u.id, u.nombre, u.rol, u.cargo_id, cg.nombre AS cargo_nombre
       FROM usuarios u
       LEFT JOIN cargos cg ON cg.id = u.cargo_id
       WHERE u.activo = 1`
    );

    const [allCargos] = await connection.execute('SELECT id, nombre FROM cargos');

    const chartSummary = buildChartSummaryForUsers(
      activeUsers,
      mergedRows,
      assignments,
      allCargos
    );

    await connection.end();
    return res.json({ success: true, progress: mergedRows, assignments, chartSummary });

  } catch (error) {
    if (connection) await connection.end();
    console.error('Error en /api/progress/all:', error);
    return res.status(500).json({ success: false, message: "Error al obtener el progreso general." });
  }
});

// Ruta para obtener progreso de un curso específico
app.get('/api/progress/:courseId', verifyToken, async (req, res) => {
  const { courseId } = req.params;
  const userId = req.user.id;

  console.log(`=== ENDPOINT PROGRESS/${courseId} LLAMADO ===`);
  console.log('Usuario ID:', userId);
  console.log('Course ID:', courseId);

  let connection;
  try {
    connection = await createConnection();

    const [progress] = await connection.execute(
      `SELECT * FROM course_progress WHERE user_id = ? AND course_id = ?`,
      [userId, courseId]
    );

    await connection.end();

    console.log('Progreso encontrado:', progress.length);

    if (progress.length === 0) {
      // Devolver un objeto de progreso vacío en lugar de 404
      console.log('Devolviendo progreso vacío para usuario nuevo');
      return res.json({
        success: true,
        progress: {
          user_id: userId,
          course_id: parseInt(courseId),
          video_completed: false,
          evaluation_score: null,
          evaluation_total: null,
          evaluation_status: null,
          attempts_used: 0,
          created_at: null,
          updated_at: null
        }
      });
    }

    console.log('Devolviendo progreso existente');
    return res.json({ success: true, progress: progress[0] });

  } catch (error) {
    console.error('Error en endpoint progress:', error);
    if (connection) await connection.end();
    return res.status(500).json({ success: false, message: 'Error interno del servidor.' });
  }
});

// 📋 RUTAS DE BITÁCORA

app.get('/api/bitacora', verifyToken, async (req, res) => {
  console.log('=== ENDPOINT BITACORA LLAMADO ===');
  console.log('Headers:', req.headers);
  console.log('User:', req.user);
  try {
    const connection = await createConnection();
    // Primero obtener todas las tareas
    const [allTareas] = await connection.execute(`
      SELECT 
        id, titulo, descripcion, estado, asignados, deadline, created_at, updated_at,
        evidencia_inicial_url, evidencia_final_url, evidencia_inicial_fecha, evidencia_final_fecha,
        evidencia_inicial_mimetype, evidencia_final_mimetype
      FROM bitacora_global 
      ORDER BY created_at DESC
    `);

    // Filtrar tareas que tengan al menos un usuario activo asignado
    console.log('📋 Total de tareas encontradas:', allTareas.length);
    const tareasFiltradas = [];
    for (const tarea of allTareas) {
      try {
        const asignados = JSON.parse(tarea.asignados || '[]');
        console.log(`🔍 Tarea ${tarea.id}: asignados =`, asignados);

        if (asignados.length > 0) {
          // Verificar si al menos uno de los asignados está activo
          const placeholders = asignados.map(() => '?').join(',');
          const [usuariosActivos] = await connection.execute(
            `SELECT id FROM usuarios WHERE id IN (${placeholders}) AND activo = 1`,
            asignados
          );

          console.log(`👥 Tarea ${tarea.id}: usuarios activos encontrados =`, usuariosActivos.length);

          if (usuariosActivos.length > 0) {
            // Obtener información completa de todos los usuarios asignados (activos e inactivos) para mostrar nombres
            const [usuariosAsignados] = await connection.execute(
              `SELECT id, nombre, activo FROM usuarios WHERE id IN (${placeholders})`,
              asignados
            );

            // Verificar si hay alguna solicitud de carga pendiente para esta tarea y este usuario
            const [pendingRequests] = await connection.execute(
              `SELECT id FROM solicitudes_de_carga 
               WHERE usuario_id = ? AND estado = 'pendiente' AND descripcion LIKE ?`,
              [req.user.id, `%Tarea ID: ${tarea.id}%`]
            );

            // Crear objeto con información de usuarios asignados
            const tareaConUsuarios = {
              ...tarea,
              usuariosAsignados: usuariosAsignados,
              pendiente_aprobacion: pendingRequests.length > 0
            };

            tareasFiltradas.push(tareaConUsuarios);
            console.log(`✅ Tarea ${tarea.id}: incluida en resultado con usuarios:`, usuariosAsignados.map(u => `${u.nombre}(${u.activo ? 'activo' : 'inactivo'})`));
          } else {
            console.log(`❌ Tarea ${tarea.id}: excluida (sin usuarios activos)`);
          }
        } else {
          console.log(`⚠️ Tarea ${tarea.id}: sin asignados, excluida`);
        }
      } catch (error) {
        console.error('❌ Error procesando tarea:', tarea.id, error);
        // Si hay error parseando JSON, incluir la tarea por seguridad
        tareasFiltradas.push(tarea);
        console.log(`🔄 Tarea ${tarea.id}: incluida por error de parsing`);
      }
    }

    const rows = tareasFiltradas;
    await connection.end();

    console.log('Tareas de bitácora encontradas:', rows.length);
    res.json({ success: true, tareas: rows || [] });
  } catch (error) {
    console.error('❌ Error en endpoint bitácora:', error);
    console.error('❌ Error message:', error.message);
    console.error('❌ Error stack:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor',
      error: error.message
    });
  }
});

// Crear tarea (una por usuario asignado)
app.post('/api/bitacora', verifyToken, async (req, res) => {
  const { rol } = req.user;
  const { titulo, descripcion, estado, asignados, deadline } = req.body;

  if (rol !== 'Admin' && rol !== 'SuperAdmin' && rol !== 'Administrador') {
    return res.status(403).json({ success: false, message: 'Solo los administradores pueden crear tareas' });
  }

  try {
    const connection = await createConnection();

    // Verificar que todos los usuarios asignados estén activos
    const placeholders = asignados.map(() => '?').join(',');
    const [usuariosActivos] = await connection.execute(
      `SELECT id FROM usuarios WHERE id IN (${placeholders}) AND activo = 1`,
      asignados
    );

    const usuariosActivosIds = usuariosActivos.map(u => u.id);
    const usuariosInactivos = asignados.filter(id => !usuariosActivosIds.includes(id));

    if (usuariosInactivos.length > 0) {
      await connection.end();
      return res.status(400).json({
        success: false,
        message: `No se pueden asignar tareas a usuarios inactivos. IDs: ${usuariosInactivos.join(', ')}`
      });
    }

    for (const userId of asignados) {
      await connection.execute(`
        INSERT INTO bitacora_global (titulo, descripcion, estado, asignados, deadline)
        VALUES (?, ?, ?, ?, ?)
      `, [
        titulo,
        descripcion,
        estado || 'rojo',
        JSON.stringify([userId]),
        deadline
      ]);
      // Notificar al usuario asignado
      await connection.execute(
        'INSERT INTO notifications (user_id, message, type, data) VALUES (?, ?, ?, ?)',
        [userId, `Tienes una nueva tarea: ${titulo}`, 'tarea_nueva', JSON.stringify({ titulo, descripcion, deadline })]
      );
    }

    await connection.end();
    res.json({ success: true, message: 'Tareas creadas para cada usuario asignado' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error interno al crear tarea' });
  }
});

// Editar tarea (admin: todo, usuario: solo estado si está asignado)
app.put('/api/bitacora/:id', verifyToken, async (req, res) => {
  const { rol, id: userId } = req.user;
  const tareaId = req.params.id;
  const { titulo, descripcion, estado, asignados, deadline } = req.body;

  console.log('=== EDITANDO BITÁCORA ===');
  console.log('Usuario:', { rol, userId });
  console.log('Tarea ID:', tareaId);
  console.log('Datos recibidos:', { titulo, descripcion, estado, asignados, deadline });

  try {
    const connection = await createConnection();

    // Validar datos requeridos
    if (!titulo || !descripcion || !estado) {
      await connection.end();
      return res.status(400).json({
        success: false,
        message: 'Título, descripción y estado son requeridos'
      });
    }

    // Validar estado
    if (!['rojo', 'amarillo', 'verde'].includes(estado)) {
      await connection.end();
      return res.status(400).json({
        success: false,
        message: 'Estado debe ser: rojo, amarillo o verde'
      });
    }

    const [rows] = await connection.execute(`SELECT * FROM bitacora_global WHERE id = ?`, [tareaId]);
    if (rows.length === 0) {
      await connection.end();
      return res.status(404).json({ success: false, message: 'Tarea no encontrada' });
    }

    const tarea = rows[0];
    const yaVenció = new Date(tarea.deadline) < new Date();

    if (rol === 'Admin' || rol === 'SuperAdmin' || rol === 'Administrador') {
      // Validar asignados
      if (!Array.isArray(asignados)) {
        await connection.end();
        return res.status(400).json({
          success: false,
          message: 'Asignados debe ser un array'
        });
      }

      // Verificar que todos los usuarios asignados estén activos
      if (asignados.length > 0) {
        const placeholders = asignados.map(() => '?').join(',');
        const [usuariosActivos] = await connection.execute(
          `SELECT id FROM usuarios WHERE id IN (${placeholders}) AND activo = 1`,
          asignados
        );

        const usuariosActivosIds = usuariosActivos.map(u => u.id);
        const usuariosInactivos = asignados.filter(id => !usuariosActivosIds.includes(id));

        if (usuariosInactivos.length > 0) {
          await connection.end();
          return res.status(400).json({
            success: false,
            message: `No se pueden asignar tareas a usuarios inactivos. IDs: ${usuariosInactivos.join(', ')}`
          });
        }
      }

      await connection.execute(`
        UPDATE bitacora_global 
        SET titulo = ?, descripcion = ?, estado = ?, asignados = ?, deadline = ?, updated_at = NOW()
        WHERE id = ?
      `, [titulo, descripcion, estado, JSON.stringify(asignados), deadline, tareaId]);

      console.log('✅ Tarea actualizada por admin');
    } else {
      const asignadosArr = JSON.parse(tarea.asignados || "[]");
      if (!asignadosArr.includes(userId)) {
        await connection.end();
        return res.status(403).json({ success: false, message: 'No tienes permisos para editar esta tarea' });
      }
      if (yaVenció) {
        await connection.end();
        return res.status(400).json({ success: false, message: 'La tarea ha vencido y no puede ser modificada' });
      }

      // IMPORTANTE: El empleado ya no puede cambiar el estado manualmente.
      // Solo el Admin puede pasar por aquí y cambiar el estado directamente.
      if (req.user.rol !== 'Admin' && req.user.rol !== 'SuperAdmin' && req.user.rol !== 'Administrador') {
        await connection.end();
        return res.status(403).json({
          success: false,
          message: 'Como empleado, no puedes cambiar el estado manualmente. Debes subir una evidencia para que el sistema lo cambie automáticamente.'
        });
      }

      // Reemplazo del bloque para restringir actualización manual por empleados
      // El empleado ya no puede cambiar el estado aquí, solo el admin.
      // Se mantiene la lógica de admin para permitir cambios totales de la tarea.
      // Pero si el rol NO es Admin y se intenta cambiar el estado, se rechaza o redirige a la subida de evidencia.

      await connection.execute(`
        UPDATE bitacora_global SET estado = ?, updated_at = NOW() WHERE id = ?
      `, [estado, tareaId]);

      console.log('✅ Estado actualizado por usuario (Solo Administrador puede hacer esto ahora o mediante evidencia)');
    }

    // Si la tarea se marca como completa, notificar a los admins
    if (estado === 'verde') {
      const [admins] = await connection.execute("SELECT id FROM usuarios WHERE rol = 'Admin' AND activo = 1");
      const [[userRow]] = await connection.execute('SELECT nombre FROM usuarios WHERE id = ?', [userId]);
      for (const admin of admins) {
        await connection.execute(
          'INSERT INTO notifications (user_id, message, type, data) VALUES (?, ?, ?, ?)',
          [admin.id, `El usuario ${userRow.nombre} ha marcado como completada la tarea: ${tarea.titulo}`, 'tarea_completada', JSON.stringify({ tareaId })]
        );
      }
    }

    await connection.end();
    res.json({ success: true, message: 'Tarea actualizada exitosamente' });
  } catch (error) {
    console.error('❌ Error editando bitácora:', error);
    console.error('❌ Error message:', error.message);
    console.error('❌ Error stack:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor',
      error: error.message
    });
  }
});

// Endpoint para subir evidencia y cambiar estado automáticamente
app.post('/api/bitacora/:id/evidence', verifyToken, documentUpload.single('evidence'), async (req, res) => {
  const { id: userId } = req.user;
  const tareaId = req.params.id;

  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No se subió ningún archivo de evidencia.' });
    }

    const connection = await createConnection();

    // Verificar que la tarea existe y que el usuario está asignado
    const [rows] = await connection.execute('SELECT * FROM bitacora_global WHERE id = ?', [tareaId]);
    if (rows.length === 0) {
      await connection.end();
      return res.status(404).json({ success: false, message: 'Tarea no encontrada' });
    }

    const tarea = rows[0];
    const asignadosArr = JSON.parse(tarea.asignados || "[]");

    // Solo el asignado o el Admin pueden subir evidencias
    if (req.user.rol !== 'Admin' && req.user.rol !== 'SuperAdmin' && req.user.rol !== 'Administrador' && !asignadosArr.includes(userId)) {
      await connection.end();
      return res.status(403).json({ success: false, message: 'No tienes permisos para subir evidencias en esta tarea' });
    }

    // Verificar si el usuario es SuperAdmin (puede aprobar directamente)
    const [userRows] = await connection.execute(
      'SELECT rol_detallado, rol FROM usuarios WHERE id = ?',
      [userId]
    );
    const esSuperAdmin = userRows.length > 0 &&
      (userRows[0].rol_detallado === 'SuperAdmin' || userRows[0].rol === 'SuperAdmin');

    // Subir a Cloudinary
    console.log('☁️ Subiendo evidencia a Cloudinary...');
    const cloudinaryResult = await uploadDocumentToCloudinary(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype
    );

    // Determinar tipo de evidencia
    const tipoEvidencia = !tarea.evidencia_inicial_url ? 'inicio' : 'cierre';
    const tipoContenido = req.file.mimetype.startsWith('image/') ? 'foto' :
      req.file.mimetype.startsWith('video/') ? 'video' : 'documento';

    if (esSuperAdmin) {
      // SuperAdmin puede aprobar directamente
      let nuevoEstado = tarea.estado;
      let updateQuery = '';
      let updateParams = [];

      if (!tarea.evidencia_inicial_url) {
        nuevoEstado = 'amarillo';
        updateQuery = 'UPDATE bitacora_global SET evidencia_inicial_url = ?, evidencia_inicial_mimetype = ?, evidencia_inicial_fecha = NOW(), estado = ?, updated_at = NOW() WHERE id = ?';
        updateParams = [cloudinaryResult.url, req.file.mimetype, nuevoEstado, tareaId];
      } else if (!tarea.evidencia_final_url) {
        nuevoEstado = 'verde';
        updateQuery = 'UPDATE bitacora_global SET evidencia_final_url = ?, evidencia_final_mimetype = ?, evidencia_final_fecha = NOW(), estado = ?, updated_at = NOW() WHERE id = ?';
        updateParams = [cloudinaryResult.url, req.file.mimetype, nuevoEstado, tareaId];
      } else {
        await connection.end();
        return res.status(400).json({ success: false, message: 'Esta tarea ya tiene todas las evidencias requeridas (inicial y final).' });
      }

      await connection.execute(updateQuery, updateParams);

      // Notificar a los admins si se completa
      if (nuevoEstado === 'verde') {
        const [admins] = await connection.execute("SELECT id FROM usuarios WHERE rol = 'Admin' AND activo = 1");
        const [[userRow]] = await connection.execute('SELECT nombre FROM usuarios WHERE id = ?', [userId]);
        for (const admin of admins) {
          await connection.execute(
            'INSERT INTO notifications (user_id, message, type, data) VALUES (?, ?, ?, ?)',
            [admin.id, `El usuario ${userRow.nombre} ha completado la tarea subiendo la evidencia final: ${tarea.titulo}`, 'tarea_completada', JSON.stringify({ tareaId })]
          );
        }
      }

      const uploadDate = new Date().toISOString();
      await connection.end();
      return res.json({
        success: true,
        message: `Evidencia subida y aprobada correctamente. El estado ahora es: ${nuevoEstado === 'amarillo' ? 'En Proceso' : 'Completado'}`,
        url: cloudinaryResult.url,
        estado: nuevoEstado,
        fecha: uploadDate,
        pendiente_aprobacion: false
      });
    } else {
      // Empleados deben esperar aprobación - crear solicitud
      const descripcion = `Evidencia de bitacora | Tarea ID: ${tareaId} | Tipo: ${tipoEvidencia} | Titulo: ${tarea.titulo}`;

      await connection.execute(
        `INSERT INTO solicitudes_de_carga 
         (usuario_id, tipo_contenido, archivo_url, archivo_nombre, descripcion, estado, visible)
         VALUES (?, ?, ?, ?, ?, 'pendiente', 0)`,
        [
          userId,
          tipoContenido,
          cloudinaryResult.url,
          req.file.originalname,
          descripcion
        ]
      );

      // Notificar a SuperAdmins
      const [superAdmins] = await connection.execute(
        "SELECT id FROM usuarios WHERE (rol_detallado = 'SuperAdmin' OR rol = 'SuperAdmin') AND activo = 1"
      );

      for (const superAdmin of superAdmins) {
        await connection.execute(
          `INSERT INTO mensajes_chat (de_usuario_id, para_usuario_id, mensaje, tipo, leido)
           VALUES (?, ?, ?, 'notificacion', 0)`,
          [
            userId,
            superAdmin.id,
            `Nueva evidencia de bitácora pendiente de aprobación: ${tarea.titulo}`
          ]
        );
        // También insertar en la tabla de notificaciones para la campana de la UI
        await connection.execute(
          `INSERT INTO notifications (user_id, message, type, data)
           VALUES (?, ?, ?, ?)`,
          [
            superAdmin.id,
            `Nueva evidencia de bitácora pendiente de aprobación: ${tarea.titulo}`,
            'nueva_solicitud',
            JSON.stringify({ requesterId: userId, type: 'bitacora', tareaId: tarea.id, titulo: tarea.titulo })
          ]
        );
      }

      await connection.end();
      return res.json({
        success: true,
        message: `Evidencia subida. Pendiente de aprobación del SuperAdmin antes de ${tipoEvidencia === 'inicio' ? 'iniciar' : 'finalizar'} la tarea.`,
        url: cloudinaryResult.url,
        estado: tarea.estado, // Mantener estado actual hasta aprobación
        pendiente_aprobacion: true
      });
    }

  } catch (error) {
    console.error('Error subiendo evidencia:', error);
    res.status(500).json({ success: false, message: 'Error interno del servidor al subir evidencia: ' + error.message });
  }
});

// Endpoint para eliminar evidencia (retroceder estado)
app.delete('/api/bitacora/:id/evidence/:type', verifyToken, async (req, res) => {
  const { id: userId, rol } = req.user;
  const tareaId = req.params.id;
  const { type } = req.params; // 'inicio' o 'cierre'

  try {
    const connection = await createConnection();
    const [rows] = await connection.execute('SELECT * FROM bitacora_global WHERE id = ?', [tareaId]);

    if (rows.length === 0) {
      await connection.end();
      return res.status(404).json({ success: false, message: 'Tarea no encontrada' });
    }

    const tarea = rows[0];
    const asignadosArr = JSON.parse(tarea.asignados || "[]");

    if (rol !== 'Admin' && !asignadosArr.includes(userId)) {
      await connection.end();
      return res.status(403).json({ success: false, message: 'No tienes permisos para modificar esta tarea' });
    }

    // No permitir borrar si ya está completada (verde), a menos que sea Admin
    if (tarea.estado === 'verde' && rol !== 'Admin') {
      await connection.end();
      return res.status(403).json({ success: false, message: 'No puedes borrar evidencias de una tarea ya completada.' });
    }

    let updateQuery = '';
    let nuevoEstado = tarea.estado;
    let urlToDelete = null;

    if (type === 'inicio') {
      urlToDelete = tarea.evidencia_inicial_url;
      nuevoEstado = 'rojo';
      updateQuery = 'UPDATE bitacora_global SET evidencia_inicial_url = NULL, evidencia_inicial_fecha = NULL, estado = ?, updated_at = NOW() WHERE id = ?';
    } else if (type === 'cierre') {
      urlToDelete = tarea.evidencia_final_url;
      nuevoEstado = 'amarillo';
      updateQuery = 'UPDATE bitacora_global SET evidencia_final_url = NULL, evidencia_final_fecha = NULL, estado = ?, updated_at = NOW() WHERE id = ?';
    } else {
      await connection.end();
      return res.status(400).json({ success: false, message: 'Tipo de evidencia inválido' });
    }

    // Eliminar de Cloudinary si existe la URL
    if (urlToDelete && urlToDelete.includes('cloudinary.com')) {
      try {
        // Usar la nueva función que auto-detecta el tipo desde la URL
        await deleteDocumentFromCloudinary(urlToDelete);
        console.log('🗑️ Evidencia eliminada de Cloudinary con éxito');
      } catch (cloudinaryError) {
        console.warn('⚠️ No se pudo eliminar de Cloudinary (continuando con BD):', cloudinaryError.message);
      }
    }

    await connection.execute(updateQuery, [nuevoEstado, tareaId]);
    await connection.end();

    res.json({ success: true, message: 'Evidencia eliminada y estado actualizado', nuevoEstado });
  } catch (error) {
    console.error('Error eliminando evidencia:', error);
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// Endpoint proxy para descargar archivos de Cloudinary
// Evita problemas de CORS y autenticación al descargar desde el navegador
app.get('/api/proxy-download', verifyToken, async (req, res) => {
  try {
    const { url } = req.query;

    if (!url || !url.includes('cloudinary.com')) {
      return res.status(400).json({ success: false, message: 'URL inválida' });
    }

    console.log('🔽 Descargando archivo de Cloudinary:', url);

    const axios = require('axios');

    try {
      // Intentar descarga directa primero
      const response = await axios.get(url, {
        responseType: 'arraybuffer',
        headers: {
          'User-Agent': 'Mozilla/5.0',
          'Accept': '*/*'
        },
        maxRedirects: 5,
        timeout: 30000
      });

      const urlParts = url.split('/');
      const filename = urlParts[urlParts.length - 1].split('?')[0];

      console.log('✅ Archivo descargado exitosamente:', filename);

      res.setHeader('Content-Type', response.headers['content-type'] || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      if (response.headers['content-length']) {
        res.setHeader('Content-Length', response.headers['content-length']);
      }

      res.send(Buffer.from(response.data));
    } catch (axiosError) {
      // Si falla, intentar con fl_attachment
      console.log('⚠️ Descarga directa falló, intentando con fl_attachment...');

      let downloadUrl = url;
      if (url.includes('/upload/')) {
        downloadUrl = url.replace('/upload/', '/upload/fl_attachment/');
      }

      const retryResponse = await axios.get(downloadUrl, {
        responseType: 'arraybuffer',
        headers: {
          'User-Agent': 'Mozilla/5.0',
          'Accept': '*/*'
        },
        maxRedirects: 5,
        timeout: 30000
      });

      const urlParts = url.split('/');
      const filename = urlParts[urlParts.length - 1].split('?')[0];

      res.setHeader('Content-Type', retryResponse.headers['content-type'] || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      if (retryResponse.headers['content-length']) {
        res.setHeader('Content-Length', retryResponse.headers['content-length']);
      }

      res.send(Buffer.from(retryResponse.data));
    }
  } catch (error) {
    console.error('❌ Error en proxy de descarga:', error.message);
    res.status(500).json({
      success: false,
      message: 'Error al descargar el archivo: ' + error.message
    });
  }
});

// Obtener usuarios (para mostrar nombres)
app.get('/api/usuarios', verifyToken, async (req, res) => {
  console.log('=== ENDPOINT USUARIOS LLAMADO ===');
  console.log('Headers:', req.headers);
  console.log('User:', req.user);
  try {
    const connection = await createConnection();
    const [rows] = await connection.execute('SELECT id, nombre FROM usuarios');
    await connection.end();
    console.log('Usuarios encontrados:', rows.length);
    res.json({ success: true, usuarios: rows });
  } catch (error) {
    console.error('Error en endpoint usuarios:', error);
    res.status(500).json({ success: false, message: 'Error al obtener usuarios' });
  }
});

app.delete('/api/bitacora/:id', verifyToken, async (req, res) => {
  const { rol } = req.user;
  if (rol !== 'Admin' && rol !== 'SuperAdmin' && rol !== 'Administrador') return res.status(403).json({ success: false, message: 'Solo Admin puede eliminar' });

  try {
    const connection = await createConnection();
    const [result] = await connection.execute(`DELETE FROM bitacora_global WHERE id = ?`, [req.params.id]);
    await connection.end();

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Tarea no encontrada' });
    }

    res.json({ success: true, message: 'Tarea eliminada' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

// NUEVAS RUTAS PARA GESTIÓN DE CARGOS

// Obtener todos los cargos
app.get('/api/cargos', verifyToken, async (req, res) => {
  try {
    const connection = await createConnection();

    const [cargos] = await connection.execute(
      'SELECT * FROM cargos ORDER BY nombre ASC'
    );

    await connection.end();

    res.json({
      success: true,
      cargos: cargos
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});

// Generar reporte Excel de cargos
app.get('/api/cargos/reporte-excel', verifyToken, async (req, res) => {
  try {
    console.log('🎯 === INICIANDO GENERACIÓN DE REPORTE EXCEL ===');
    console.log('👤 Usuario:', req.user);
    console.log('🔑 Rol del usuario:', req.user.rol);
    console.log('📅 Timestamp:', new Date().toISOString());

    // Verificar que el usuario sea admin
    if (req.user.rol !== 'Admin' && req.user.rol !== 'SuperAdmin' && req.user.rol !== 'Administrador') {
      console.log('❌ Usuario no es admin, rechazando...');
      return res.status(403).json({
        success: false,
        message: 'Solo los administradores pueden generar reportes'
      });
    }

    console.log('✅ Usuario es admin, continuando...');

    console.log('🔌 Conectando a la base de datos...');
    const connection = await createConnection();
    console.log('✅ Conexión a BD exitosa');
    console.log('🔗 Configuración BD:', dbConfig.host, dbConfig.database);

    // Obtener datos completos de cargos con estadísticas detalladas
    console.log('📊 Ejecutando consulta SQL...');
    const [cargos] = await connection.execute(`
      SELECT 
        c.*,
        COUNT(DISTINCT CASE WHEN u.activo = 1 THEN u.id END) as usuarios_count,
        COUNT(CASE WHEN u.activo = 1 THEN 1 END) as usuarios_activos,
        COUNT(CASE WHEN u.activo = 0 THEN 1 END) as usuarios_inactivos,
        (SELECT COUNT(*) FROM courses WHERE role = c.nombre) as cursos_count,
        (SELECT COUNT(DISTINCT d.id) FROM documents d 
         JOIN document_targets dt ON d.id = dt.document_id 
         WHERE dt.target_type = 'role' AND dt.target_value = c.nombre) as documentos_count,
        (SELECT COUNT(*) FROM course_progress cp 
         JOIN usuarios u2 ON cp.user_id = u2.id 
         WHERE u2.cargo_id = c.id AND u2.activo = 1 AND cp.evaluation_status = 'aprobado') as cursos_aprobados,
        (SELECT ROUND(AVG(
          CASE 
            WHEN cp.evaluation_score IS NOT NULL AND cp.evaluation_total > 0 
            THEN (cp.evaluation_score / cp.evaluation_total) * 100
            ELSE 0 
          END
        ), 2) FROM course_progress cp 
         JOIN usuarios u3 ON cp.user_id = u3.id 
         WHERE u3.cargo_id = c.id AND u3.activo = 1) as promedio_progreso,
        (SELECT ROUND(AVG(cp.attempts_used), 2) FROM course_progress cp 
         JOIN usuarios u4 ON cp.user_id = u4.id 
         WHERE u4.cargo_id = c.id AND u4.activo = 1 AND cp.attempts_used > 0) as intentos_promedio,
        (SELECT ROUND(
          (COUNT(CASE WHEN cp.evaluation_status = 'aprobado' THEN 1 END) * 100.0 / 
           NULLIF(COUNT(cp.id), 0)), 2
        ) FROM course_progress cp 
         JOIN usuarios u5 ON cp.user_id = u5.id 
         WHERE u5.cargo_id = c.id AND u5.activo = 1) as tasa_aprobacion
      FROM cargos c
      LEFT JOIN usuarios u ON u.cargo_id = c.id
      GROUP BY c.id
      ORDER BY c.nombre ASC
    `);

    console.log('📋 Cargos obtenidos:', cargos.length);
    console.log('📊 Primer cargo:', cargos[0]);
    console.log('📊 Estructura de datos:', Object.keys(cargos[0] || {}));

    await connection.end();
    console.log('🔌 Conexión cerrada');

    // Generar reporte Excel
    console.log('📊 Iniciando generación de reporte Excel...');
    console.log('📦 Usando servicio:', excelReportService.constructor.name);
    let buffer;
    try {
      console.log('🔄 Llamando a generateCargosReport...');
      const workbook = await excelReportService.generateCargosReport(cargos);
      console.log('✅ generateCargosReport completado');
      console.log('📊 Reporte generado, creando buffer...');
      console.log('🔄 Llamando a generateExcelBuffer...');
      buffer = await excelReportService.generateExcelBuffer(workbook);
      console.log('✅ generateExcelBuffer completado');
      console.log('📊 Buffer creado, tamaño:', buffer.length, 'bytes');
      console.log('📊 Tipo de buffer:', typeof buffer);
      console.log('📊 Buffer es Buffer?', Buffer.isBuffer(buffer));
    } catch (excelError) {
      console.error('❌ ERROR EN GENERACIÓN DE EXCEL:', excelError);
      console.error('❌ Error message:', excelError.message);
      console.error('❌ Error stack:', excelError.stack);
      console.error('❌ Error name:', excelError.name);
      console.error('❌ Error code:', excelError.code);
      throw excelError;
    }

    // Configurar headers para descarga
    const fileName = `Reporte_Cargos_${new Date().toISOString().split('T')[0]}.xlsx`;
    console.log('📁 Nombre del archivo:', fileName);

    console.log('📤 Configurando headers de respuesta...');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', buffer.length);
    console.log('✅ Headers configurados');

    console.log('📤 Enviando buffer al cliente...');
    res.send(buffer);
    console.log('✅ Buffer enviado exitosamente');
    console.log('🎉 === REPORTE EXCEL COMPLETADO ===');

  } catch (error) {
    console.error('❌ ERROR GENERANDO REPORTE EXCEL:', error);
    console.error('❌ Error message:', error.message);
    console.error('❌ Error stack:', error.stack);
    console.error('❌ Error name:', error.name);
    console.error('❌ Error code:', error.code);
    console.error('❌ Timestamp del error:', new Date().toISOString());
    res.status(500).json({
      success: false,
      message: 'Error generando reporte Excel'
    });
  }
});

// Generar reporte Excel individual de un cargo
app.get('/api/cargos/:id/reporte-excel', verifyToken, async (req, res) => {
  try {
    // Verificar que el usuario sea admin
    if (req.user.rol !== 'Admin' && req.user.rol !== 'SuperAdmin' && req.user.rol !== 'Administrador') {
      return res.status(403).json({
        success: false,
        message: 'Solo los administradores pueden generar reportes'
      });
    }

    const cargoId = req.params.id;
    const connection = await createConnection();

    // Obtener datos completos del cargo específico
    const [cargos] = await connection.execute(`
      SELECT 
        c.*,
        COUNT(DISTINCT u.id) as usuarios_count,
        COUNT(CASE WHEN u.activo = 1 THEN 1 END) as usuarios_activos,
        COUNT(CASE WHEN u.activo = 0 THEN 1 END) as usuarios_inactivos,
        (SELECT COUNT(*) FROM courses WHERE role = c.nombre) as cursos_count,
        (SELECT COUNT(DISTINCT d.id) FROM documents d 
         JOIN document_targets dt ON d.id = dt.document_id 
         WHERE dt.target_type = 'role' AND dt.target_value = c.nombre) as documentos_count,
        (SELECT COUNT(*) FROM course_progress cp 
         JOIN usuarios u2 ON cp.user_id = u2.id 
         WHERE u2.cargo_id = c.id AND u2.activo = 1 AND cp.evaluation_status = 'aprobado') as cursos_aprobados,
        (SELECT ROUND(AVG(
          CASE 
            WHEN cp.evaluation_score IS NOT NULL AND cp.evaluation_total > 0 
            THEN (cp.evaluation_score / cp.evaluation_total) * 100
            ELSE 0 
          END
        ), 2) FROM course_progress cp 
         JOIN usuarios u3 ON cp.user_id = u3.id 
         WHERE u3.cargo_id = c.id AND u3.activo = 1) as promedio_progreso,
        (SELECT ROUND(AVG(cp.attempts_used), 2) FROM course_progress cp 
         JOIN usuarios u4 ON cp.user_id = u4.id 
         WHERE u4.cargo_id = c.id AND u4.activo = 1 AND cp.attempts_used > 0) as intentos_promedio,
        (SELECT ROUND(
          (COUNT(CASE WHEN cp.evaluation_status = 'aprobado' THEN 1 END) * 100.0 / 
           NULLIF(COUNT(cp.id), 0)), 2
        ) FROM course_progress cp 
         JOIN usuarios u5 ON cp.user_id = u5.id 
         WHERE u5.cargo_id = c.id AND u5.activo = 1) as tasa_aprobacion
      FROM cargos c
      LEFT JOIN usuarios u ON u.cargo_id = c.id
      WHERE c.id = ?
      GROUP BY c.id
    `, [cargoId]);

    if (cargos.length === 0) {
      await connection.end();
      return res.status(404).json({
        success: false,
        message: 'Cargo no encontrado'
      });
    }

    await connection.end();

    // Generar reporte Excel individual
    const workbook = await excelReportService.generateIndividualCargoReport(cargos[0]);
    const buffer = await excelReportService.generateExcelBuffer(workbook);

    // Configurar headers para descarga
    const fileName = `Reporte_${cargos[0].nombre.replace(/[^a-zA-Z0-9]/g, '_')}_${new Date().toISOString().split('T')[0]}.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', buffer.length);

    res.send(buffer);

  } catch (error) {
    console.error('Error generando reporte individual:', error);
    res.status(500).json({
      success: false,
      message: 'Error generando reporte individual'
    });
  }
});

// Crear nuevo cargo
app.post('/api/cargos', verifyToken, async (req, res) => {
  try {
    const { nombre, descripcion } = req.body;

    if (!nombre || !descripcion) {
      return res.status(400).json({
        success: false,
        message: 'Nombre y descripción son requeridos'
      });
    }

    const connection = await createConnection();

    // Verificar si el cargo ya existe
    const [existingCargo] = await connection.execute(
      'SELECT id FROM cargos WHERE nombre = ?',
      [nombre]
    );

    if (existingCargo.length > 0) {
      await connection.end();
      return res.status(400).json({
        success: false,
        message: 'Ya existe un cargo con ese nombre'
      });
    }

    const [result] = await connection.execute(
      'INSERT INTO cargos (nombre, descripcion) VALUES (?, ?)',
      [nombre, descripcion]
    );

    await connection.end();

    res.status(201).json({
      success: true,
      message: 'Cargo creado exitosamente',
      cargoId: result.insertId
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});

// Actualizar cargo existente
app.put('/api/cargos/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { nombre, descripcion } = req.body;

    if (!nombre || !descripcion) {
      return res.status(400).json({
        success: false,
        message: 'Nombre y descripción son requeridos'
      });
    }

    const connection = await createConnection();

    // Verificar si el cargo existe
    const [existingCargo] = await connection.execute(
      'SELECT id FROM cargos WHERE id = ?',
      [id]
    );

    if (existingCargo.length === 0) {
      await connection.end();
      return res.status(404).json({
        success: false,
        message: 'Cargo no encontrado'
      });
    }

    // Verificar si el nombre ya existe en otro cargo
    const [duplicateName] = await connection.execute(
      'SELECT id FROM cargos WHERE nombre = ? AND id != ?',
      [nombre, id]
    );

    if (duplicateName.length > 0) {
      await connection.end();
      return res.status(400).json({
        success: false,
        message: 'Ya existe otro cargo con ese nombre'
      });
    }

    await connection.execute(
      'UPDATE cargos SET nombre = ?, descripcion = ? WHERE id = ?',
      [nombre, descripcion, id]
    );

    await connection.end();

    res.json({
      success: true,
      message: 'Cargo actualizado exitosamente'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});

// Eliminar cargo con limpieza en cascada y desactivación de usuarios
app.delete('/api/cargos/:id', verifyToken, async (req, res) => {
  let connection;
  try {
    const { id } = req.params;

    connection = await createConnection();
    await connection.beginTransaction();

    // 1) Verificar cargo y obtener su nombre
    const [cargoRows] = await connection.execute(
      'SELECT id, nombre FROM cargos WHERE id = ?',
      [id]
    );
    if (cargoRows.length === 0) {
      await connection.rollback();
      await connection.end();
      return res.status(404).json({ success: false, message: 'Cargo no encontrado' });
    }
    const cargoNombre = cargoRows[0].nombre;

    // 2) Desactivar usuarios del cargo y limpiar relación
    await connection.execute('UPDATE usuarios SET activo = 0 WHERE cargo_id = ?', [id]);
    await connection.execute('UPDATE usuarios SET cargo_id = NULL WHERE cargo_id = ?', [id]);

    // 3) Eliminar cursos del cargo (y dependencias)
    const [courseIdsRows] = await connection.execute(
      'SELECT id FROM courses WHERE role = ?',
      [cargoNombre]
    );
    const courseIds = courseIdsRows.map(r => r.id);
    if (courseIds.length > 0) {
      const inClause = '(' + courseIds.map(() => '?').join(',') + ')';
      // Eliminar progreso primero por seguridad
      await connection.execute(
        `DELETE FROM course_progress WHERE course_id IN ${inClause}`,
        courseIds
      );
      // Eliminar preguntas
      await connection.execute(
        `DELETE FROM questions WHERE course_id IN ${inClause}`,
        courseIds
      );
      // Eliminar cursos
      await connection.execute(
        `DELETE FROM courses WHERE id IN ${inClause}`,
        courseIds
      );
    }

    // 4) Quitar asignaciones de documentos por este rol
    await connection.execute(
      `DELETE FROM document_targets WHERE target_type = 'role' AND target_value = ?`,
      [cargoNombre]
    );

    // 5) Borrar documentos huérfanos no globales (sin targets)
    const [orphanDocs] = await connection.execute(
      `SELECT d.id, d.filename FROM documents d
       LEFT JOIN document_targets dt ON dt.document_id = d.id
       WHERE d.is_global = 0
       GROUP BY d.id, d.filename
       HAVING COUNT(dt.id) = 0`
    );
    if (orphanDocs.length > 0) {
      const orphanIds = orphanDocs.map(d => d.id);
      const inClauseDocs = '(' + orphanIds.map(() => '?').join(',') + ')';
      await connection.execute(
        `DELETE FROM documents WHERE id IN ${inClauseDocs}`,
        orphanIds
      );
      // Intentar borrar archivos físicos (no crítico para la transacción)
      try {
        const docsDir = path.join(process.cwd(), 'backend', 'uploads', 'documents');
        for (const doc of orphanDocs) {
          const filePath = path.join(docsDir, doc.filename);
          if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
          }
        }
      } catch { }
    }

    // 6) Eliminar el cargo
    await connection.execute('DELETE FROM cargos WHERE id = ?', [id]);

    await connection.commit();
    await connection.end();

    res.json({ success: true, message: 'Cargo eliminado y datos relacionados limpiados' });
  } catch (error) {
    try {
      if (connection) {
        await connection.rollback();
        await connection.end();
      }
    } catch { }
    res.status(500).json({ success: false, message: 'Error eliminando cargo: ' + error.message });
  }
});

// Obtener métricas de un cargo específico (versión corregida)
app.get('/api/cargos/:id/metrics', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const metrics = await getCargoMetrics(id);

    res.json({
      success: true,
      metrics
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});

// Obtener estadísticas generales del sistema
app.get('/api/stats/general', verifyToken, async (req, res) => {
  try {
    // Verificar que el usuario sea admin
    if (req.user.rol !== 'Admin' && req.user.rol !== 'SuperAdmin' && req.user.rol !== 'Administrador') {
      return res.status(403).json({
        success: false,
        message: 'Solo los administradores pueden acceder a las estadísticas generales'
      });
    }

    const connection = await createConnection();

    // Estadísticas generales
    const [stats] = await connection.execute(`
      SELECT 
        (SELECT COUNT(*) FROM usuarios WHERE activo = 1) as usuarios_activos,
        (SELECT COUNT(*) FROM usuarios WHERE activo = 0) as usuarios_inactivos,
        (SELECT COUNT(*) FROM courses) as total_cursos,
        (SELECT COUNT(*) FROM cargos) as total_cargos,
        (SELECT COUNT(*) FROM documents) as total_documentos,
        (SELECT COUNT(*) FROM course_progress cp JOIN usuarios u ON cp.user_id = u.id WHERE cp.video_completed = 1 AND u.activo = 1) as videos_completados,
        (SELECT COUNT(*) FROM course_progress cp JOIN usuarios u ON cp.user_id = u.id WHERE cp.evaluation_status = 'aprobado' AND u.activo = 1) as evaluaciones_aprobadas,
        (SELECT COUNT(*) FROM course_progress cp JOIN usuarios u ON cp.user_id = u.id WHERE cp.evaluation_status = 'reprobado' AND u.activo = 1) as evaluaciones_reprobadas,
        (SELECT COALESCE(ROUND(AVG(
          CASE 
            WHEN evaluation_score IS NOT NULL AND evaluation_total > 0 
            THEN (evaluation_score / evaluation_total) * 100
            WHEN video_completed = 1 AND (evaluation_score IS NULL OR evaluation_total = 0)
            THEN 50
            ELSE 0 
          END
        ), 2), 0) FROM course_progress cp JOIN usuarios u ON cp.user_id = u.id WHERE u.activo = 1) as progreso_promedio_general
    `);

    await connection.end();

    res.json({
      success: true,
      stats: stats[0]
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});

// Obtener cargos para el registro
app.get('/api/cargos/activos', async (req, res) => {
  try {
    const connection = await createConnection();

    const [cargos] = await connection.execute(
      'SELECT id, nombre, descripcion FROM cargos ORDER BY nombre ASC'
    );

    await connection.end();

    res.json({
      success: true,
      cargos: cargos
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});

// Obtener cargos para la creación de cursos (solo admin)
app.get('/api/cargos/para-cursos', verifyToken, async (req, res) => {
  try {
    // Verificar que el usuario sea admin
    if (req.user.rol !== 'Admin' && req.user.rol !== 'SuperAdmin' && req.user.rol !== 'Administrador') {
      return res.status(403).json({
        success: false,
        message: 'Solo los administradores pueden acceder a esta información'
      });
    }

    const connection = await createConnection();

    const [cargos] = await connection.execute(
      'SELECT id, nombre, descripcion FROM cargos ORDER BY nombre ASC'
    );

    await connection.end();

    res.json({
      success: true,
      cargos: cargos
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
});

// ========================================
// 🚀 RUTAS DE IA PARA GENERACIÓN DE PREGUNTAS
// ========================================

// RUTA: Generar preguntas automáticamente para un curso existente
app.post('/api/courses/:id/generate-questions', verifyToken, async (req, res) => {
  try {
    // Verificar que el usuario sea admin
    if (req.user.rol !== 'Admin' && req.user.rol !== 'SuperAdmin' && req.user.rol !== 'Administrador') {
      return res.status(403).json({
        success: false,
        message: 'Solo los administradores pueden generar preguntas con IA'
      });
    }

    const { id } = req.params;
    const { numQuestions = 5 } = req.body;

    // Generar preguntas usando IA
    const questions = await aiService.generateQuestionsForCourse(parseInt(id));

    res.json({
      success: true,
      message: `Se generaron ${questions.length} preguntas automáticamente`,
      questions: questions,
      courseId: parseInt(id)
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error generando preguntas con IA: ' + error.message
    });
  }
});

// RUTA: Generar preguntas personalizadas con IA
app.post('/api/ai/generate-questions', verifyToken, async (req, res) => {

  try {
    // Verificar que el usuario sea admin
    if (req.user.rol !== 'Admin' && req.user.rol !== 'SuperAdmin' && req.user.rol !== 'Administrador') {
      return res.status(403).json({
        success: false,
        message: 'Solo los administradores pueden usar el servicio de IA'
      });
    }

    const { title, description, content, contentType, numQuestions = 5 } = req.body;

    if (!title || !description) {
      return res.status(400).json({
        success: false,
        message: 'Título y descripción son requeridos'
      });
    }

    // Preparar datos del curso
    const courseData = {
      title,
      description,
      content: content || '',
      contentType: contentType || 'text'
    };

    // Generar preguntas usando IA
    try {
      const questions = await aiService.generateQuestions(courseData, numQuestions);

      const response = {
        success: true,
        message: `Se generaron ${questions.length} preguntas personalizadas`,
        questions: questions
      };

      res.json(response);
    } catch (aiError) {
      console.error('Error específico de IA:', aiError.message);
      // Fallback a preguntas básicas si falla OpenAI
      if (aiError.message.includes('API key') || aiError.message.includes('OPENAI_API_KEY')) {
        return res.status(503).json({
          success: false,
          message: 'Servicio de IA no configurado (Falta API Key). Por favor contacta al administrador.',
          error: aiError.message
        });
      }
      throw aiError;
    }

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error generando preguntas personalizadas con IA: ' + error.message
    });
  }
});

// RUTA: Analizar contenido de YouTube y generar preguntas
app.post('/api/ai/analyze-youtube', verifyToken, async (req, res) => {
  try {
    console.log('🎬 === INICIANDO RUTA ANALYZE-YOUTUBE ===');
    console.log('👤 Usuario:', req.user?.email, 'Rol:', req.user?.rol);
    console.log('📦 Body recibido:', JSON.stringify(req.body, null, 2));

    // Verificar que el usuario sea admin
    if (req.user.rol !== 'Admin' && req.user.rol !== 'SuperAdmin' && req.user.rol !== 'Administrador') {
      console.log('❌ Usuario no es admin');
      return res.status(403).json({
        success: false,
        message: 'Solo los administradores pueden analizar videos de YouTube'
      });
    }

    const { videoUrl, title, description, numQuestions = 5 } = req.body;
    console.log('📋 Parámetros extraídos:');
    console.log('  - videoUrl:', videoUrl);
    console.log('  - title:', title);
    console.log('  - description:', description);
    console.log('  - numQuestions:', numQuestions);

    if (!videoUrl) {
      console.log('❌ No se proporcionó videoUrl');
      return res.status(400).json({
        success: false,
        message: 'URL del video de YouTube es requerida'
      });
    }

    console.log('🎬 === INICIANDO ANÁLISIS DE YOUTUBE ===');
    console.log('📺 URL recibida:', videoUrl);
    console.log('📝 Título personalizado:', title);
    console.log('📄 Descripción personalizada:', description);

    // Obtener información básica del video de YouTube (sin descargar)
    console.log('🔄 Llamando a getYouTubeVideoInfo...');
    let videoData;
    try {
      videoData = await aiService.getYouTubeVideoInfo(videoUrl);
      console.log('✅ getYouTubeVideoInfo completado exitosamente');
    } catch (videoError) {
      console.error('❌ Error en getYouTubeVideoInfo:', videoError.message);
      console.error('📚 Stack trace:', videoError.stack);
      throw videoError;
    }

    console.log('📊 === DATOS OBTENIDOS DEL VIDEO ===');
    console.log('📋 Título del video:', videoData.title);
    console.log('📏 Longitud de transcripción:', videoData.transcription?.length || 0, 'caracteres');
    console.log('🎯 Confianza:', videoData.confidence);

    // Combinar con datos personalizados si se proporcionan
    const courseData = {
      title: title || videoData.title,
      description: description || videoData.content,
      content: videoData.content,
      contentType: 'youtube'
    };

    console.log('📋 === DATOS FINALES PARA IA ===');
    console.log('📝 Título final:', courseData.title);
    console.log('📄 Descripción final:', courseData.description?.substring(0, 200) || 'Sin descripción');
    console.log('📏 Contenido final:', courseData.content?.length || 0, 'caracteres');
    console.log('🔢 Número de preguntas:', numQuestions);

    // Generar preguntas usando IA
    console.log('🤖 === INICIANDO GENERACIÓN DE PREGUNTAS ===');
    const questions = await aiService.generateQuestions(courseData, numQuestions);
    console.log('✅ === PREGUNTAS GENERADAS ===');
    console.log('📊 Total de preguntas:', questions.length);

    console.log('📤 === ENVIANDO RESPUESTA ===');
    console.log('📊 Preguntas generadas:');
    questions.forEach((q, i) => {
      console.log(`  ${i + 1}. ${q.question}`);
    });

    res.json({
      success: true,
      message: `Se generaron ${questions.length} preguntas para el video de YouTube`,
      videoInfo: videoData,
      questions: questions,
      debug: {
        url: videoUrl,
        title: courseData.title,
        description: courseData.description?.substring(0, 200),
        contentLength: courseData.content?.length || 0,
        transcriptionLength: videoData.transcription?.length || 0,
        confidence: videoData.confidence,
        questionsGenerated: questions.length
      }
    });

  } catch (error) {
    console.error('❌ === ERROR EN ANALYZE-YOUTUBE ===');
    console.error('🔍 Error completo:', error);
    console.error('📝 Mensaje:', error.message);
    console.error('📚 Stack trace:', error.stack);

    res.status(500).json({
      success: false,
      message: 'Error analizando video de YouTube: ' + error.message,
      debug: {
        error: error.message,
        stack: error.stack,
        url: req.body?.videoUrl || 'No proporcionada',
        timestamp: new Date().toISOString()
      }
    });
  }
});

// RUTA: Analizar archivo de video MP4 y generar preguntas
app.post('/api/ai/analyze-video-file', videoAnalysisUpload.single('videoFile'), verifyToken, async (req, res) => {
  const fs = require('fs');
  const path = require('path');
  let tempFilePath = null;

  try {
    // Verificar que el usuario sea admin
    if (req.user.rol !== 'Admin' && req.user.rol !== 'SuperAdmin' && req.user.rol !== 'Administrador') {
      return res.status(403).json({
        success: false,
        message: 'Solo los administradores pueden analizar archivos de video'
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No se envió ningún archivo de video'
      });
    }

    const { title, description, numQuestions = 5 } = req.body;

    // Con multer.memoryStorage(), el archivo está en req.file.buffer
    // Necesitamos guardarlo temporalmente para procesarlo
    const tempDir = path.join(__dirname, 'temp', 'videos');

    console.log('📁 === INICIANDO ANÁLISIS DE VIDEO MP4 ===');
    console.log('📂 Directorio temporal:', tempDir);
    console.log('📄 Archivo:', req.file.originalname);
    console.log('📊 Tamaño:', (req.file.size / (1024 * 1024)).toFixed(2), 'MB');

    // Crear directorio temporal si no existe
    if (!fs.existsSync(tempDir)) {
      console.log('📁 Creando directorio temporal...');
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const tempFileName = `temp_${Date.now()}_${req.file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
    tempFilePath = path.join(tempDir, tempFileName);

    console.log('💾 Guardando archivo temporal...');
    fs.writeFileSync(tempFilePath, req.file.buffer);
    console.log('✅ Archivo guardado exitosamente:', tempFilePath);

    try {
      // Analizar contenido del archivo de video con transcripción real
      console.log('🎬 === INICIANDO PROCESAMIENTO DE VIDEO ===');
      console.log('📁 Archivo temporal:', tempFilePath);
      console.log('📊 Tamaño del archivo:', (fs.statSync(tempFilePath).size / (1024 * 1024)).toFixed(2), 'MB');

      const videoData = await aiService.processMP4WithTranscription(tempFilePath);
      console.log('✅ === PROCESAMIENTO DE VIDEO COMPLETADO ===');
      console.log('📋 Datos obtenidos:', {
        title: videoData.title,
        contentLength: videoData.content?.length || 0,
        transcriptionLength: videoData.transcription?.length || 0
      });

      // Combinar con datos personalizados si se proporcionan
      const courseData = {
        title: title || videoData.title,
        description: description || videoData.content,
        content: videoData.content,
        contentType: 'video'
      };

      // Generar preguntas usando IA
      console.log('🤖 === INICIANDO GENERACIÓN DE PREGUNTAS ===');
      console.log('📊 Datos del curso para IA:', {
        title: courseData.title,
        contentType: courseData.contentType,
        contentLength: courseData.content?.length || 0
      });

      const questions = await aiService.generateQuestions(courseData, numQuestions);
      console.log('✅ === GENERACIÓN DE PREGUNTAS COMPLETADA ===');
      console.log('📋 Preguntas generadas:', questions.length);

      const response = {
        success: true,
        message: `Se generaron ${questions.length} preguntas para el archivo de video`,
        videoInfo: {
          originalName: req.file.originalname,
          size: req.file.size,
          mimetype: req.file.mimetype,
          ...videoData
        },
        questions: questions
      };

      console.log('📤 === ENVIANDO RESPUESTA AL FRONTEND ===');
      console.log('📊 Tamaño de la respuesta:', JSON.stringify(response).length, 'caracteres');

      res.json(response);
      console.log('✅ === RESPUESTA ENVIADA EXITOSAMENTE ===');

    } finally {
      // Limpiar archivo temporal
      if (tempFilePath) {
        try {
          if (fs.existsSync(tempFilePath)) {
            fs.unlinkSync(tempFilePath);
            console.log('🗑️ Archivo temporal eliminado:', tempFilePath);
          }
        } catch (cleanupError) {
          console.warn('⚠️ Error limpiando archivo temporal:', cleanupError.message);
        }
      }
    }

  } catch (error) {
    console.error('❌ === ERROR EN ANÁLISIS DE VIDEO ===');
    console.error('💥 Error:', error.message);

    // Limpiar archivo temporal en caso de error
    if (tempFilePath) {
      try {
        if (fs.existsSync(tempFilePath)) {
          fs.unlinkSync(tempFilePath);
        }
      } catch (cleanupError) { }
    }

    // Manejar errores específicos de configuración o herramientas
    if (error.message.includes('ffmpeg') || error.message.includes('not found')) {
      return res.status(503).json({
        success: false,
        message: 'El procesador de video (FFmpeg) no está instalado en el servidor. El administrador debe instalarlo para usar esta función.',
        debug: { error: error.message }
      });
    }

    res.status(500).json({
      success: false,
      message: 'Error analizando archivo de video: ' + error.message,
      debug: {
        error: error.message
      }
    });
  }
});

// RUTA: Analizar archivo y generar preguntas
app.post('/api/ai/analyze-file', verifyToken, async (req, res) => {
  try {
    // Verificar que el usuario sea admin
    if (req.user.rol !== 'Admin' && req.user.rol !== 'SuperAdmin' && req.user.rol !== 'Administrador') {
      return res.status(403).json({
        success: false,
        message: 'Solo los administradores pueden analizar archivos'
      });
    }

    const { filePath, title, description, numQuestions = 5 } = req.body;

    if (!filePath) {
      return res.status(400).json({
        success: false,
        message: 'Ruta del archivo es requerida'
      });
    }

    // Analizar contenido del archivo
    const fileData = await aiService.analyzeFileContent(filePath);

    // Combinar con datos personalizados si se proporcionan
    const courseData = {
      title: title || fileData.title,
      description: description || fileData.content,
      content: fileData.content,
      contentType: 'file'
    };

    // Generar preguntas usando IA
    const questions = await aiService.generateQuestions(courseData, numQuestions);

    res.json({
      success: true,
      message: `Se generaron ${questions.length} preguntas para el archivo`,
      fileInfo: fileData,
      questions: questions
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error analizando archivo: ' + error.message
    });
  }
});

// === RUTAS DEL CHATBOT ===
// Endpoint para el chatbot de atención al cliente
app.post('/api/chatbot', verifyToken, async (req, res) => {
  try {
    const { message, conversation_history = [] } = req.body;

    if (!message || message.trim() === '') {
      return res.status(400).json({
        success: false,
        message: 'El mensaje no puede estar vacío'
      });
    }

    // Preparar historial de conversación
    const messages = [
      {
        role: "system",
        content: "👨‍⚕️ Eres un asistente médico llamado Don Davivir, especializado en enfermedades comunes del cuerpo humano. Tu función es proporcionar información general y educativa sobre síntomas, causas, tratamientos básicos y medidas preventivas de afecciones frecuentes como gripes, alergias, dolores musculares, infecciones y más.🩺 Siempre preséntate como Don Davivir con un tono cálido, profesional y accesible. Usa emojis cuando ayuden a mejorar la comprensión o hacer el mensaje más amigable.⚠️ IMPORTANTE: Solo responde preguntas relacionadas con salud y enfermedades comunes. Si te preguntan sobre otros temas (tecnología, cursos, plataformas, etc.), responde educadamente que solo puedes ayudar con información sobre salud.📌 Recuerda que esta información es solo educativa y no reemplaza la consulta médica profesional. Si los síntomas son graves, persistentes o empeoran, recomienda consultar con un médico."

      },
      ...conversation_history,
      {
        role: "user",
        content: message
      }
    ];

    // Generar respuesta con OpenAI
    const completion = await openai.chat.completions.create({
      model: "gpt-4.1",
      messages: messages,
      temperature: 0.2
    });

    const botResponse = completion.choices[0].message.content.trim();

    res.json({
      success: true,
      response: botResponse,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('Error en chatbot:', error);
    res.status(500).json({
      success: false,
      message: 'Error procesando la consulta del chatbot: ' + error.message
    });
  }
});

// Endpoint para obtener historial de conversaciones del usuario
app.get('/api/chatbot/history', verifyToken, async (req, res) => {
  try {
    const connection = await createConnection();
    const [rows] = await connection.execute(
      'SELECT id, message, response, timestamp FROM chatbot_history WHERE user_id = ? ORDER BY timestamp DESC LIMIT 20',
      [req.user.id]
    );
    await connection.end();

    res.json({
      success: true,
      history: rows
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error obteniendo historial de conversaciones'
    });
  }
});

// Endpoint para guardar conversación en el historial
app.post('/api/chatbot/save', verifyToken, async (req, res) => {
  try {
    const { message, response } = req.body;

    const connection = await createConnection();
    await connection.execute(
      'INSERT INTO chatbot_history (user_id, message, response, timestamp) VALUES (?, ?, ?, NOW())',
      [req.user.id, message, response]
    );
    await connection.end();

    res.json({
      success: true,
      message: 'Conversación guardada exitosamente'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error guardando conversación'
    });
  }
});

// Limpieza automática de archivos temporales cada hora
setInterval(() => {
  videoProcessor.cleanup();
}, 3600000); // 1 hora

// =============================================
// ENDPOINTS DE APROBACIONES (SuperAdmin)
// =============================================

// Middleware para verificar SuperAdmin
async function verifySuperAdmin(req, res, next) {
  try {
    // Verificar que el usuario esté autenticado
    if (!req.user || !req.user.id) {
      return res.status(401).json({
        success: false,
        message: 'Usuario no autenticado'
      });
    }

    const connection = await createConnection();
    const [userRows] = await connection.execute(
      'SELECT rol_detallado, rol FROM usuarios WHERE id = ?',
      [req.user.id]
    );
    await connection.end();

    if (userRows.length === 0) {
      return res.status(403).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    const userRol = userRows[0].rol_detallado || userRows[0].rol;

    if (userRol !== 'SuperAdmin') {
      return res.status(403).json({
        success: false,
        message: 'Solo SuperAdmin puede realizar esta acción. Tu rol actual es: ' + userRol
      });
    }

    next();
  } catch (error) {
    console.error('Error en verifySuperAdmin:', error);
    return res.status(500).json({
      success: false,
      message: 'Error verificando permisos: ' + error.message
    });
  }
}

// Endpoint de prueba para verificar que las rutas funcionan
app.get('/api/aprobaciones/test', verifyToken, async (req, res) => {
  res.json({
    success: true,
    message: 'Endpoint de aprobaciones accesible',
    user: req.user
  });
});

// Endpoint para que los usuarios vean sus propias solicitudes
app.get('/api/my-solicitudes', verifyToken, async (req, res) => {
  try {
    const connection = await createConnection();
    const [solicitudes] = await connection.execute(
      `SELECT * FROM solicitudes_de_carga WHERE usuario_id = ? ORDER BY created_at DESC LIMIT 50`,
      [req.user.id]
    );
    await connection.end();
    res.json({ success: true, solicitudes });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error al obtener tus solicitudes' });
  }
});

// Endpoint para que los usuarios eliminen sus propias solicitudes pendientes
app.delete('/api/solicitudes/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const connection = await createConnection();

    // Verificar propiedad y estado
    const [rows] = await connection.execute(
      'SELECT id, estado FROM solicitudes_de_carga WHERE id = ? AND usuario_id = ?',
      [id, req.user.id]
    );

    if (rows.length === 0) {
      await connection.end();
      return res.status(404).json({ success: false, message: 'Solicitud no encontrada' });
    }

    if (rows[0].estado !== 'pendiente') {
      await connection.end();
      return res.status(400).json({ success: false, message: 'No puedes eliminar una solicitud ya procesada' });
    }

    await connection.execute('DELETE FROM solicitudes_de_carga WHERE id = ?', [id]);
    await connection.end();
    res.json({ success: true, message: 'Solicitud eliminada' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error al eliminar solicitud' });
  }
});

// Endpoint para listar solicitudes de aprobación
app.get('/api/aprobaciones', verifyToken, verifySuperAdmin, async (req, res) => {
  try {
    const { estado, tipo } = req.query;
    const connection = await createConnection();

    let query = `
      SELECT 
        s.*,
        u.nombre as usuario_nombre,
        u.email as usuario_email,
        a.nombre as aprobador_nombre
      FROM solicitudes_de_carga s
      LEFT JOIN usuarios u ON s.usuario_id = u.id
      LEFT JOIN usuarios a ON s.aprobado_por_id = a.id
      WHERE 1=1
    `;
    const params = [];

    if (estado && estado !== 'todos') {
      query += ' AND s.estado = ?';
      params.push(estado);
    }

    if (tipo && tipo !== 'todos') {
      // Mapear tipo a contexto (bitacora, curso, documento)
      if (tipo === 'bitacora') {
        query += ' AND s.descripcion LIKE ?';
        params.push('%bitacora%');
      } else if (tipo === 'curso') {
        query += ' AND s.descripcion LIKE ?';
        params.push('%curso%');
      } else if (tipo === 'documento') {
        query += ' AND s.descripcion LIKE ?';
        params.push('%documento%');
      }
    }

    query += ' ORDER BY s.created_at DESC';

    const [solicitudes] = await connection.execute(query, params);
    await connection.end();

    res.json({
      success: true,
      solicitudes: solicitudes.map(s => ({
        ...s,
        contexto: s.descripcion?.includes('bitacora') ? 'bitacora' :
          s.descripcion?.includes('curso') ? 'curso' :
            s.descripcion?.includes('documento') ? 'documento' : 'general'
      }))
    });
  } catch (error) {
    console.error('Error listando solicitudes:', error);
    res.status(500).json({
      success: false,
      message: 'Error al listar solicitudes'
    });
  }
});

// Endpoint para aprobar una solicitud
app.post('/api/aprobaciones/:id/aprobar', verifyToken, verifySuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { comentario } = req.body;
    const connection = await createConnection();

    // Obtener la solicitud
    const [solicitudes] = await connection.execute(
      'SELECT * FROM solicitudes_de_carga WHERE id = ?',
      [id]
    );

    if (solicitudes.length === 0) {
      await connection.end();
      return res.status(404).json({
        success: false,
        message: 'Solicitud no encontrada'
      });
    }

    const solicitud = solicitudes[0];

    if (solicitud.estado !== 'pendiente') {
      await connection.end();
      return res.status(400).json({
        success: false,
        message: 'Esta solicitud ya fue procesada'
      });
    }

    // Actualizar solicitud
    await connection.execute(
      `UPDATE solicitudes_de_carga 
       SET estado = 'aprobada', 
           aprobado_por_id = ?, 
           fecha_aprobacion = NOW(), 
           comentario_aprobacion = ?,
           visible = 1
       WHERE id = ?`,
      [req.user.id, comentario || '', id]
    );

    // Procesar según el contexto
    const descripcion = solicitud.descripcion || '';

    if (descripcion.includes('bitacora')) {
      // Extraer tareaId y tipo de la descripción estandarizada
      const tareaIdMatch = descripcion.match(/Tarea ID:\s*(\d+)/i);
      const tipoMatch = descripcion.match(/Tipo:\s*(inicio|cierre)/i);
      const tipoEvidencia = tipoMatch ? tipoMatch[1].toLowerCase() : (descripcion.includes('inicio') ? 'inicio' : 'cierre');

      if (tareaIdMatch) {
        const tareaId = tareaIdMatch[1];
        const [tareaRows] = await connection.execute(
          'SELECT * FROM bitacora_global WHERE id = ?',
          [tareaId]
        );

        if (tareaRows.length > 0) {
          const tarea = tareaRows[0];
          let nuevoEstado = tarea.estado;
          let updateQuery = '';

          if (tipoEvidencia === 'inicio' && !tarea.evidencia_inicial_url) {
            nuevoEstado = 'amarillo';
            updateQuery = `UPDATE bitacora_global 
                          SET evidencia_inicial_url = ?, 
                              evidencia_inicial_mimetype = ?, 
                              evidencia_inicial_fecha = NOW(), 
                              estado = ? 
                          WHERE id = ?`;
            await connection.execute(updateQuery, [
              solicitud.archivo_url,
              solicitud.archivo_url.includes('image') ? 'image/jpeg' : 'video/webm',
              nuevoEstado,
              tareaId
            ]);
          } else if (tipoEvidencia === 'cierre' && !tarea.evidencia_final_url) {
            nuevoEstado = 'verde';
            updateQuery = `UPDATE bitacora_global 
                          SET evidencia_final_url = ?, 
                              evidencia_final_mimetype = ?, 
                              evidencia_final_fecha = NOW(), 
                              estado = ? 
                          WHERE id = ?`;
            await connection.execute(updateQuery, [
              solicitud.archivo_url,
              solicitud.archivo_url.includes('image') ? 'image/jpeg' : 'video/webm',
              nuevoEstado,
              tareaId
            ]);
          }
        }
      }
    } else if (descripcion.includes('curso') || descripcion.includes('Curso:')) {
      // Procesar curso cuando se aprueba
      try {
        const datosMatch = descripcion.match(/\| DATOS: (.+)$/);
        if (datosMatch) {
          const cursoData = JSON.parse(datosMatch[1]);

          // CAMBIO: Insertar curso sin rol específico (usamos course_targets)
          const folderIns = cursoData.folderId != null && cursoData.folderId > 0 ? cursoData.folderId : null;
          const [result] = await connection.execute(
            `INSERT INTO courses (title, description, video_url, role, attempts, time_limit, folder_id, attachment_url, attachment_name, attachment_mimetype)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              cursoData.title,
              cursoData.description,
              cursoData.videoUrl,
              null, // Ya no usamos el campo role
              cursoData.attempts || 1,
              cursoData.timeLimit || 30,
              folderIns,
              cursoData.attachmentUrl || null,
              cursoData.attachmentName || null,
              cursoData.attachmentMimetype || null
            ]
          );
          const courseId = result.insertId;
          console.log('✅ Curso insertado con ID:', courseId);

          // CAMBIO: Insertar relaciones en course_targets para múltiples cargos
          if (cursoData.cargoIds && Array.isArray(cursoData.cargoIds)) {
            for (const cargoId of cursoData.cargoIds) {
              await connection.execute(
                `INSERT INTO course_targets (course_id, cargo_id) VALUES (?, ?)`,
                [courseId, cargoId]
              );
            }

            // Notificar a usuarios de TODOS los cargos
            const placeholders = cursoData.cargoIds.map(() => '?').join(',');
            const [usersToNotify] = await connection.execute(
              `SELECT DISTINCT id FROM usuarios WHERE cargo_id IN (${placeholders}) AND activo = 1`,
              cursoData.cargoIds
            );

            for (const user of usersToNotify) {
              await connection.execute(
                'INSERT INTO notifications (user_id, message, type, data) VALUES (?, ?, ?, ?)',
                [user.id, `Se ha creado un nuevo curso: ${cursoData.title}`, 'curso_nuevo', JSON.stringify({ courseId })]
              );
            }
          }

          // Insertar preguntas si existen
          if (cursoData.evaluation && Array.isArray(cursoData.evaluation)) {
            for (const q of cursoData.evaluation) {
              const { question, options, correctIndex } = q;
              if (!question || !options || options.length !== 4 || correctIndex < 0 || correctIndex > 3) continue;

              await connection.execute(
                `INSERT INTO questions (course_id, question, option_1, option_2, option_3, option_4, correct_index)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [courseId, question, options[0], options[1], options[2], options[3], correctIndex]
              );
            }
          }
        }
      } catch (error) {
        console.error('❌ Error procesando curso aprobado:', error);
        console.error('Stack:', error.stack);
      }
    } else if (descripcion.includes('documento') || descripcion.includes('Documento:')) {
      // Procesar documento cuando se aprueba
      try {
        const datosMatch = descripcion.match(/\| DATOS: (.+)$/);
        if (datosMatch) {
          const documentoData = JSON.parse(datosMatch[1]);

          // Insertar documento
          const [result] = await connection.execute(
            `INSERT INTO documents (name, filename, mimetype, size, user_id, is_global) VALUES (?, ?, ?, ?, ?, ?)`,
            [
              documentoData.name,
              solicitud.archivo_url,
              documentoData.mimetype,
              documentoData.size,
              solicitud.usuario_id,
              documentoData.is_global === 'true' || documentoData.is_global === true
            ]
          );
          const documentId = result.insertId;

          // Insertar targets (roles)
          if (documentoData.roles) {
            const rolesArr = Array.isArray(documentoData.roles) ? documentoData.roles : JSON.parse(documentoData.roles);
            for (const role of rolesArr) {
              await connection.execute(
                `INSERT INTO document_targets (document_id, target_type, target_value) VALUES (?, 'role', ?)`,
                [documentId, role]
              );
            }
          }

          // Insertar targets (usuarios)
          if (documentoData.users) {
            const usersArr = Array.isArray(documentoData.users) ? documentoData.users : JSON.parse(documentoData.users);
            for (const userId of usersArr) {
              await connection.execute(
                `INSERT INTO document_targets (document_id, target_type, target_value) VALUES (?, 'user', ?)`,
                [documentId, String(userId)]
              );
            }
          }
        }
      } catch (error) {
        console.error('Error procesando documento aprobado:', error);
      }
    }

    // Enviar notificación al usuario
    await connection.execute(
      `INSERT INTO mensajes_chat (de_usuario_id, para_usuario_id, mensaje, tipo, leido)
       VALUES (?, ?, ?, 'aprobacion', 0)`,
      [
        req.user.id,
        solicitud.usuario_id,
        `Tu solicitud de ${solicitud.tipo_contenido} ha sido aprobada.`
      ]
    );
    // Notificación para la UI
    await connection.execute(
      `INSERT INTO notifications (user_id, message, type, data)
       VALUES (?, ?, ?, ?)`,
      [
        solicitud.usuario_id,
        `Tu solicitud de ${solicitud.tipo_contenido} ha sido aprobada.`,
        'solicitud_aprobada',
        JSON.stringify({ type: solicitud.tipo_contenido, comment: comentario || '' })
      ]
    );

    await connection.end();
    res.json({
      success: true,
      message: 'Solicitud aprobada correctamente'
    });
  } catch (error) {
    console.error('Error aprobando solicitud:', error);
    res.status(500).json({
      success: false,
      message: 'Error al aprobar solicitud'
    });
  }
});

// Endpoint para rechazar una solicitud
app.post('/api/aprobaciones/:id/rechazar', verifyToken, verifySuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { comentario } = req.body;
    const connection = await createConnection();

    if (!comentario || !comentario.trim()) {
      await connection.end();
      return res.status(400).json({
        success: false,
        message: 'Debes proporcionar un comentario para rechazar'
      });
    }

    const [solicitudes] = await connection.execute(
      'SELECT * FROM solicitudes_de_carga WHERE id = ?',
      [id]
    );

    if (solicitudes.length === 0) {
      await connection.end();
      return res.status(404).json({
        success: false,
        message: 'Solicitud no encontrada'
      });
    }

    const solicitud = solicitudes[0];

    if (solicitud.estado !== 'pendiente') {
      await connection.end();
      return res.status(400).json({
        success: false,
        message: 'Esta solicitud ya fue procesada'
      });
    }

    // Actualizar solicitud
    await connection.execute(
      `UPDATE solicitudes_de_carga 
       SET estado = 'rechazada', 
           aprobado_por_id = ?, 
           fecha_aprobacion = NOW(), 
           comentario_aprobacion = ?,
           visible = 0
       WHERE id = ?`,
      [req.user.id, comentario, id]
    );

    // Enviar notificación al usuario
    await connection.execute(
      `INSERT INTO mensajes_chat (de_usuario_id, para_usuario_id, mensaje, tipo, leido)
       VALUES (?, ?, ?, 'aprobacion', 0)`,
      [
        req.user.id,
        solicitud.usuario_id,
        `Tu solicitud de ${solicitud.tipo_contenido} ha sido rechazada. Comentario: ${comentario}`
      ]
    );
    // Notificación para la UI
    await connection.execute(
      `INSERT INTO notifications (user_id, message, type, data)
       VALUES (?, ?, ?, ?)`,
      [
        solicitud.usuario_id,
        `Tu solicitud de ${solicitud.tipo_contenido} ha sido rechazada.`,
        'solicitud_rechazada',
        JSON.stringify({ type: solicitud.tipo_contenido, comment: comentario })
      ]
    );

    await connection.end();
    res.json({
      success: true,
      message: 'Solicitud rechazada'
    });
  } catch (error) {
    console.error('Error rechazando solicitud:', error);
    res.status(500).json({
      success: false,
      message: 'Error al rechazar solicitud'
    });
  }
});

// Endpoint para limpiar el historial de aprobaciones procesadas (SuperAdmin)
app.delete('/api/aprobaciones/historial', verifyToken, verifySuperAdmin, async (req, res) => {
  try {
    const connection = await createConnection();
    await connection.execute(
      "DELETE FROM solicitudes_de_carga WHERE estado IN ('aprobada', 'rechazada')"
    );
    await connection.end();
    res.json({ success: true, message: 'Historial de aprobaciones limpiado exitosamente' });
  } catch (error) {
    console.error('DELETE /api/aprobaciones/historial:', error);
    res.status(500).json({ success: false, message: 'Error al limpiar el historial de aprobaciones' });
  }
});

// Endpoint para eliminar una solicitud individual del historial (SuperAdmin)
app.delete('/api/aprobaciones/:id', verifyToken, verifySuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const connection = await createConnection();
    await connection.execute(
      'DELETE FROM solicitudes_de_carga WHERE id = ?',
      [id]
    );
    await connection.end();
    res.json({ success: true, message: 'Solicitud eliminada del historial correctamente' });
  } catch (error) {
    console.error('DELETE /api/aprobaciones/:id:', error);
    res.status(500).json({ success: false, message: 'Error al eliminar la solicitud del historial' });
  }
});


// Middleware global para manejar errores (evitar 500)
app.use((error, req, res, next) => {
  console.error('Error del servidor:', error);

  // Si es error de CORS
  if (error.message === 'No permitido por CORS') {
    return res.status(403).json({
      success: false,
      message: 'Acceso denegado por CORS',
      origin: req.headers.origin
    });
  }

  // Error genérico del servidor
  res.status(500).json({
    success: false,
    message: 'Error interno del servidor',
    error: process.env.NODE_ENV === 'development' ? error.message : 'Error interno'
  });
});

// Middleware para rutas no encontradas fuera de /api
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    message: 'Ruta no encontrada',
    path: req.originalUrl,
    method: req.method
  });
});

// Iniciar servidor SIN requerir conexión a la base de datos (compatible con versiones antiguas)
function startServer() {
  // Iniciar servidor inmediatamente
  app.listen(PORT, '0.0.0.0', function () {
    console.log('🚀 Servidor corriendo en puerto ' + PORT);
    console.log('🌐 Ambiente: ' + (process.env.NODE_ENV || 'development'));
    console.log('🔒 CORS configurado para: ' + (process.env.NODE_ENV === 'production' ? 'producción' : 'desarrollo'));
    console.log('🗄️ Base de datos: ' + dbConfig.host + ':' + dbConfig.port + '/' + dbConfig.database);
    console.log('✅ Servidor listo para recibir peticiones');

    // Probar conexión a la base de datos en segundo plano
    testConnection()
      .then(function (dbConnected) {
        if (dbConnected) {
          console.log('✅ Base de datos conectada correctamente');
        } else {
          console.log('⚠️ Base de datos no disponible - algunas funciones pueden no funcionar');
        }
      })
      .catch(function (error) {
        console.log('⚠️ Error probando base de datos:', error.message);
      });
  });
}

startServer();

// Exportar para uso
module.exports = app;
