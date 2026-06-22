import React, { useState, useEffect } from 'react';
import { FaCheck, FaTimes, FaEye, FaFileAlt, FaVideo, FaImage, FaClock, FaCheckCircle, FaTimesCircle, FaGlobe, FaUserShield, FaBook } from 'react-icons/fa';
import Modal from '../components/Modal';
import DocPreviewModal from '../components/DocPreviewModal';
import './AdminAprobaciones.css';
import { BACKEND_URL } from '../utils/api';

const API_URL = BACKEND_URL;

function parseSolicitudDatos(description) {
  if (!description || !description.includes('| DATOS:')) return null;
  try {
    return JSON.parse(description.split('| DATOS:')[1].trim());
  } catch {
    return null;
  }
}

function isCursoSolicitud(solicitud) {
  if (!solicitud) return false;
  return solicitud.contexto === 'curso' || (solicitud.descripcion || '').includes('Curso:');
}

function isProbableVideoUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const u = url.split('?')[0].toLowerCase();
  if (u.includes('youtube.com') || u.includes('youtu.be')) return true;
  return /\.(mp4|webm|ogg|mov|m4v)(\b|$)/i.test(u) || u.includes('/video/') || u.includes('video/upload');
}

function getYouTubeEmbedSrc(url) {
  if (!url || typeof url !== 'string') return null;
  const m = url.match(/(?:youtu\.be\/|embed\/|watch\?v=|v\/)([A-Za-z0-9_-]{6,})/);
  if (m && m[1]) return `https://www.youtube.com/embed/${m[1]}`;
  try {
    const u = new URL(url);
    const v = u.searchParams.get('v');
    if (v) return `https://www.youtube.com/embed/${v}`;
    if (u.hostname.includes('youtu.be')) {
      const id = u.pathname.replace(/\//g, '');
      if (id.length >= 6) return `https://www.youtube.com/embed/${id}`;
    }
  } catch { /* ignore */ }
  return null;
}

function isCursoJsonPayload(description, jsonData) {
  if (!jsonData || typeof jsonData !== 'object') return false;
  if (description && description.includes('Curso:')) return true;
  return jsonData.title != null && (jsonData.videoUrl !== undefined || Array.isArray(jsonData.cargoIds));
}

function buildCargoNameMap(cargos) {
  const map = {};
  (cargos || []).forEach((c) => {
    if (c?.id != null) map[c.id] = c.nombre;
  });
  return map;
}

function formatCargoIds(cargoIds, cargoNameById) {
  if (!Array.isArray(cargoIds) || cargoIds.length === 0) return '';
  return cargoIds
    .map((id) => cargoNameById[id] || cargoNameById[String(id)] || `Cargo #${id}`)
    .join(', ');
}

const ParsedDescription = ({ description, cargoNameById = {} }) => {
  if (!description) return null;

  try {
    // Intentar separar el texto plano de los datos JSON
    // Formato esperado: "Documento: ... - Global: ... | DATOS: {...}"
    const parts = description.split('| DATOS:');
    const mainText = parts[0] || '';
    const jsonStr = parts[1] || '{}';

    // Parsear metadatos del texto plano
    const metaItems = mainText.split(' - ').map(item => item.trim()).filter(Boolean);

    // Parsear JSON
    let jsonData = {};
    try {
      jsonData = JSON.parse(jsonStr);
    } catch (e) {
      console.warn('Error parsing JSON details', e);
    }

    const formatSize = (bytes) => {
      if (!bytes) return '';
      const sizes = ['Bytes', 'KB', 'MB', 'GB'];
      const i = Math.floor(Math.log(bytes) / Math.log(1024));
      return `${parseFloat((bytes / Math.pow(1024, i)).toFixed(2))} ${sizes[i]}`;
    };

    /* --- Solicitud de curso (metadatos legibles; el vídeo/adjunto se ven en la zona de archivo) --- */
    if (isCursoJsonPayload(description, jsonData)) {
      const evalArr = Array.isArray(jsonData.evaluation) ? jsonData.evaluation : [];
      return (
        <div className="parsed-description curso-solicitud-meta">
          <div className="description-tags">
            <span className="tag tag-global">
              <FaBook /> Curso
            </span>
          </div>
          {jsonData.title && (
            <div className="description-main-item">
              <strong>Título:</strong> {jsonData.title}
            </div>
          )}
          {jsonData.description && (
            <div className="description-main-item" style={{ whiteSpace: 'pre-wrap' }}>
              <strong>Descripción:</strong> {jsonData.description}
            </div>
          )}
          {Array.isArray(jsonData.cargoIds) && jsonData.cargoIds.length > 0 && (
            <div className="description-main-item description-cargos-list">
              <strong>Cargos:</strong>{' '}
              <span className="cargos-nombres">{formatCargoIds(jsonData.cargoIds, cargoNameById)}</span>
            </div>
          )}
          {(jsonData.attempts != null || jsonData.timeLimit != null) && (
            <div className="description-details-grid">
              {jsonData.attempts != null && (
                <div className="detail-item">
                  <span className="detail-label">Intentos</span>
                  <span className="detail-value">{jsonData.attempts}</span>
                </div>
              )}
              {jsonData.timeLimit != null && (
                <div className="detail-item">
                  <span className="detail-label">Tiempo límite</span>
                  <span className="detail-value">{jsonData.timeLimit}</span>
                </div>
              )}
            </div>
          )}
          {evalArr.length > 0 && (
            <div className="description-main-item">
              <strong>Evaluación:</strong> {evalArr.length} pregunta{evalArr.length !== 1 ? 's' : ''}
            </div>
          )}
          {jsonData.attachmentName && (
            <div className="description-details-grid">
              <div className="detail-item full-width">
                <span className="detail-label">Material adjunto</span>
                <span className="detail-value">{jsonData.attachmentName}</span>
              </div>
              {jsonData.attachmentMimetype && (
                <div className="detail-item">
                  <span className="detail-label">Tipo adjunto</span>
                  <span className="detail-value">{jsonData.attachmentMimetype}</span>
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    // Extraer valores específicos para mostrar mejor
    const documento = metaItems.find(i => i.startsWith('Documento:'))?.replace('Documento:', '').trim();
    const isGlobal = metaItems.find(i => i.includes('Global: true'));
    const roles = metaItems.find(i => i.startsWith('Roles:'))?.replace('Roles:', '').trim();
    let cleanRoles = roles && roles !== '[]' ? roles : null;

    // Limpiar roles si vienen con formato ["Rol"] o [Rol]
    if (cleanRoles) {
      if (cleanRoles.startsWith('["') && cleanRoles.endsWith('"]')) {
        cleanRoles = cleanRoles.slice(2, -2);
      } else if (cleanRoles.startsWith('[') && cleanRoles.endsWith(']')) {
        cleanRoles = cleanRoles.slice(1, -1);
      }
      cleanRoles = cleanRoles.replace(/"/g, '');
    }

    return (
      <div className="parsed-description">
        {/* Chips de Categorías */}
        <div className="description-tags">
          {isGlobal && (
            <span className="tag tag-global">
              <FaGlobe /> Global
            </span>
          )}
          {cleanRoles && (
            <span className="tag tag-roles">
              <FaUserShield /> {cleanRoles}
            </span>
          )}
        </div>

        {/* Información Principal Resaltada */}
        {documento && (
          <div className="description-main-item">
            <strong>Documento/Referencia:</strong> {documento}
          </div>
        )}

        {/* Detalles Técnicos en Grid */}
        {jsonData && Object.keys(jsonData).length > 0 && (
          <div className="description-details-grid">
            {jsonData.size && (
              <div className="detail-item">
                <span className="detail-label">Tamaño</span>
                <span className="detail-value">{formatSize(jsonData.size)}</span>
              </div>
            )}
            {jsonData.mimetype && (
              <div className="detail-item">
                <span className="detail-label">Tipo</span>
                <span className="detail-value">{jsonData.mimetype}</span>
              </div>
            )}
            {jsonData.roles && jsonData.roles.length > 0 && jsonData.roles !== "[]" && ( // Evitar duplicar si ya lo mostramos arriba o si está vacío
              <div className="detail-item full-width">
                <span className="detail-label">Roles Asignados</span>
                <span className="detail-value-list">
                  {(() => {
                    let rolesToDisplay = jsonData.roles;
                    // Si es string que parece array, limpiarlo
                    if (typeof rolesToDisplay === 'string') {
                      if (rolesToDisplay.startsWith('["')) rolesToDisplay = rolesToDisplay.slice(2, -2);
                      else if (rolesToDisplay.startsWith('[')) rolesToDisplay = rolesToDisplay.slice(1, -1);
                      rolesToDisplay = rolesToDisplay.replace(/"/g, '');
                    } else if (Array.isArray(rolesToDisplay)) {
                      rolesToDisplay = rolesToDisplay.join(', ');
                    }
                    return rolesToDisplay;
                  })()}
                </span>
              </div>
            )}
            {jsonData.name && jsonData.name !== documento && ( // Mostrar nombre real si difiere del documento
              <div className="detail-item full-width">
                <span className="detail-label">Nombre Archivo</span>
                <span className="detail-value">{jsonData.name}</span>
              </div>
            )}
          </div>
        )}
      </div>
    );
  } catch (err) {
    // Fallback si falla el parseo
    return <p className="solicitud-descripcion">{description}</p>;
  }
};

const AdminAprobaciones = () => {
  const [solicitudes, setSolicitudes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedSolicitud, setSelectedSolicitud] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [docPreview, setDocPreview] = useState({ open: false, url: '', name: '' });
  const [filtro, setFiltro] = useState('todos'); // 'todos', 'pendientes', 'aprobadas', 'rechazadas'
  const [tipoFiltro, setTipoFiltro] = useState('todos'); // 'todos', 'bitacora', 'curso', 'documento'
  const [cargosLista, setCargosLista] = useState([]);

  const cargoNameById = React.useMemo(() => buildCargoNameMap(cargosLista), [cargosLista]);

  useEffect(() => {
    fetchSolicitudes();
  }, [filtro, tipoFiltro]);

  useEffect(() => {
    const token = localStorage.getItem('authToken');
    if (!token) return;
    fetch(`${API_URL}/api/cargos`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((data) => {
        if (data.success && Array.isArray(data.cargos)) setCargosLista(data.cargos);
      })
      .catch(() => {});
  }, []);

  const fetchSolicitudes = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem('authToken');
      const params = new URLSearchParams();
      if (filtro !== 'todos') params.append('estado', filtro);
      if (tipoFiltro !== 'todos') params.append('tipo', tipoFiltro);

      const response = await fetch(`${API_URL}/api/aprobaciones?${params.toString()}`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        setSolicitudes(data.solicitudes || []);
      } else {
        const errorData = await response.json().catch(() => ({}));
        console.error('Error cargando solicitudes:', errorData);
        alert(`Error al cargar solicitudes: ${errorData.message || response.statusText}`);
      }
    } catch (error) {
      alert('Error de conexión');
    } finally {
      setLoading(false);
    }
  };

  const handleLimpiarHistorial = async () => {
    const confirmClear = window.confirm(
      "¿Estás seguro de que deseas limpiar el historial de solicitudes procesadas (aprobadas y rechazadas)? Esto no eliminará las solicitudes que estén pendientes."
    );
    if (!confirmClear) return;

    try {
      const token = localStorage.getItem('authToken');
      const response = await fetch(`${API_URL}/api/aprobaciones/historial`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (response.ok) {
        alert('✅ Historial de solicitudes procesadas limpiado correctamente');
        fetchSolicitudes();
      } else {
        const errorData = await response.json().catch(() => ({}));
        alert(`❌ Error: ${errorData.message || 'No se pudo limpiar el historial'}`);
      }
    } catch (error) {
      alert('❌ Error de conexión');
    }
  };

  const eliminarSolicitudHistorial = async (id) => {
    const confirmDelete = window.confirm("¿Estás seguro de que deseas eliminar esta solicitud del historial?");
    if (!confirmDelete) return;

    try {
      const token = localStorage.getItem('authToken');
      const response = await fetch(`${API_URL}/api/aprobaciones/${id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (response.ok) {
        alert('✅ Solicitud eliminada del historial');
        fetchSolicitudes();
      } else {
        const errorData = await response.json().catch(() => ({}));
        alert(`❌ Error: ${errorData.message || 'No se pudo eliminar la solicitud'}`);
      }
    } catch (error) {
      alert('❌ Error de conexión');
    }
  };



  const aprobarSolicitud = async (id, comentario = '') => {
    try {
      const token = localStorage.getItem('authToken');
      const response = await fetch(`${API_URL}/api/aprobaciones/${id}/aprobar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ comentario })
      });

      if (response.ok) {
        alert('✅ Solicitud aprobada');
        fetchSolicitudes();
        if (modalOpen) setModalOpen(false);
      } else {
        const errorData = await response.json();
        alert(`❌ Error: ${errorData.message || 'No se pudo aprobar'}`);
      }
    } catch (error) {
      alert('❌ Error de conexión');
    }
  };

  const rechazarSolicitud = async (id, comentario = '') => {
    if (!comentario.trim()) {
      const coment = prompt('Ingresa un comentario explicando el rechazo:');
      if (!coment || !coment.trim()) {
        alert('Debes ingresar un comentario para rechazar');
        return;
      }
      comentario = coment;
    }

    try {
      const token = localStorage.getItem('authToken');
      const response = await fetch(`${API_URL}/api/aprobaciones/${id}/rechazar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ comentario })
      });

      if (response.ok) {
        alert('❌ Solicitud rechazada');
        fetchSolicitudes();
        if (modalOpen) setModalOpen(false);
      } else {
        const errorData = await response.json();
        alert(`❌ Error: ${errorData.message || 'No se pudo rechazar'}`);
      }
    } catch (error) {
      alert('❌ Error de conexión');
    }
  };

  const openDetailModal = (solicitud) => {
    setSelectedSolicitud(solicitud);
    setModalOpen(true);
  };

  const getTipoIcon = (tipo) => {
    switch (tipo) {
      case 'foto':
        return <FaImage />;
      case 'video':
        return <FaVideo />;
      case 'curso':
        return <FaBook />;
      case 'documento':
        return <FaFileAlt />;
      default:
        return <FaFileAlt />;
    }
  };

  const getEstadoBadge = (estado) => {
    switch (estado) {
      case 'pendiente':
        return <span className="badge badge-pendiente"><FaClock /> Pendiente</span>;
      case 'aprobada':
        return <span className="badge badge-aprobada"><FaCheckCircle /> Aprobada</span>;
      case 'rechazada':
        return <span className="badge badge-rechazada"><FaTimesCircle /> Rechazada</span>;
      default:
        return <span className="badge">{estado}</span>;
    }
  };

  const getTipoContenido = (solicitud) => {
    if (isCursoSolicitud(solicitud)) return 'curso';
    if (solicitud.tipo_contenido) return solicitud.tipo_contenido;
    if (solicitud.contexto === 'bitacora') return 'foto';
    if (solicitud.contexto === 'curso') return 'curso';
    if (solicitud.contexto === 'documento') return 'documento';
    return 'documento';
  };

  const handleDownload = async (url, fileName) => {
    try {
      if (url && url.startsWith('http')) {
        // Intentar descarga como blob primero (mejor para forzar descarga)
        const response = await fetch(url);
        if (!response.ok) throw new Error('Error al descargar');

        const blob = await response.blob();
        const blobUrl = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = fileName || 'documento';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(blobUrl);
      } else {
        window.open(url, '_blank');
      }
    } catch (e) {
      console.error('Download failed, using fallback', e);
      window.open(url, '_blank');
    }
  };

  if (loading) {
    return (
      <div className="admin-aprobaciones-container">
        <div className="loading">Cargando solicitudes...</div>
      </div>
    );
  }

  return (
    <div className="admin-aprobaciones-container">
      <div className="admin-aprobaciones-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '15px', marginBottom: '20px' }}>
        <div>
          <h1 style={{ margin: 0 }}>Panel de Aprobaciones</h1>
          <p style={{ margin: '5px 0 0 0' }}>Gestiona las solicitudes de carga de evidencias, cursos y documentos</p>
        </div>
        <button
          onClick={handleLimpiarHistorial}
          style={{
            padding: '10px 18px',
            backgroundColor: '#ff3b30',
            color: '#fff',
            border: 'none',
            borderRadius: '8px',
            cursor: 'pointer',
            fontWeight: 'bold',
            fontSize: '0.9rem',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            transition: 'background-color 0.2s',
          }}
          onMouseOver={(e) => e.target.style.backgroundColor = '#e03027'}
          onMouseOut={(e) => e.target.style.backgroundColor = '#ff3b30'}
        >
          🗑️ Limpiar Historial
        </button>
      </div>

      <div className="filtros-container">
        <div className="filtro-group">
          <label>Estado:</label>
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
            <option value="todos">Todos</option>
            <option value="pendiente">Pendientes</option>
            <option value="aprobada">Aprobadas</option>
            <option value="rechazada">Rechazadas</option>
          </select>
        </div>
        <div className="filtro-group">
          <label>Tipo:</label>
          <select value={tipoFiltro} onChange={(e) => setTipoFiltro(e.target.value)}>
            <option value="todos">Todos</option>
            <option value="bitacora">Bitácora</option>
            <option value="curso">Cursos</option>
            <option value="documento">Documentos</option>
          </select>
        </div>
      </div>

      <div className="solicitudes-grid">
        {solicitudes.length === 0 ? (
          <div className="no-solicitudes">
            <p>No hay solicitudes {filtro !== 'todos' ? `en estado "${filtro}"` : ''}</p>
          </div>
        ) : (
          solicitudes.map((solicitud) => (
            <div key={solicitud.id} className="solicitud-card">
              <div className="solicitud-header">
                <div className="solicitud-tipo">
                  {getTipoIcon(getTipoContenido(solicitud))}
                  <span className="tipo-text">{solicitud.contexto || 'General'}</span>
                </div>
                {getEstadoBadge(solicitud.estado)}
              </div>

              <div className="solicitud-body">
                <div className="solicitud-info">
                  <p className="solicitud-usuario">
                    <strong>Usuario:</strong> {solicitud.usuario_nombre || 'N/A'}
                  </p>
                  <p className="solicitud-fecha">
                    <strong>Fecha:</strong> {new Date(solicitud.created_at).toLocaleString('es-CO')}
                  </p>

                  {solicitud.descripcion && (
                    <div className="solicitud-descripcion-container">
                      <ParsedDescription description={solicitud.descripcion} cargoNameById={cargoNameById} />
                    </div>
                  )}
                </div>

                {(() => {
                  const datos = parseSolicitudDatos(solicitud.descripcion || '');
                  const tipo = getTipoContenido(solicitud);
                  const videoSrc = tipo === 'curso' ? (datos?.videoUrl || solicitud.archivo_url) : solicitud.archivo_url;
                  const hasMedia =
                    solicitud.archivo_url ||
                    (tipo === 'curso' && (datos?.videoUrl || datos?.attachmentUrl));
                  if (!hasMedia) return null;

                  const showVideoThumb =
                    (tipo === 'video' || (tipo === 'curso' && videoSrc && isProbableVideoUrl(videoSrc)));
                  const isFoto = tipo === 'foto';
                  const ytEmbed = videoSrc && isProbableVideoUrl(videoSrc) ? getYouTubeEmbedSrc(videoSrc) : null;

                  return (
                    <div className="solicitud-preview">
                      {showVideoThumb && videoSrc && !ytEmbed ? (
                        <video
                          src={videoSrc}
                          muted
                          playsInline
                          preload="metadata"
                          className="preview-video"
                          style={{
                            maxHeight: 140,
                            width: '100%',
                            objectFit: 'cover',
                            borderRadius: 8,
                            cursor: 'pointer',
                            background: '#111',
                          }}
                          onClick={() => openDetailModal(solicitud)}
                        />
                      ) : showVideoThumb && videoSrc && ytEmbed ? (
                        <div className="preview-documento" onClick={() => openDetailModal(solicitud)}>
                          <FaVideo size={40} />
                          <span>Vista previa (YouTube)</span>
                        </div>
                      ) : isFoto && solicitud.archivo_url ? (
                        <img
                          src={solicitud.archivo_url}
                          alt="Preview"
                          className="preview-image"
                          onClick={() => openDetailModal(solicitud)}
                        />
                      ) : tipo === 'curso' && datos?.attachmentUrl && !videoSrc ? (
                        <div className="preview-documento" onClick={() => openDetailModal(solicitud)}>
                          <FaFileAlt size={40} />
                          <span>{datos.attachmentName || 'Material adjunto'}</span>
                        </div>
                      ) : tipo === 'curso' ? (
                        <div className="preview-documento" onClick={() => openDetailModal(solicitud)}>
                          <FaVideo size={36} />
                          <span>Vídeo del curso</span>
                        </div>
                      ) : (
                        <div className="preview-documento" onClick={() => openDetailModal(solicitud)}>
                          <FaFileAlt size={40} />
                          <span>{solicitud.archivo_nombre || 'Documento'}</span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div className="solicitud-footer">
                {solicitud.estado === 'pendiente' && (
                  <div className="solicitud-actions">
                    <button
                      className="btn-aprobar"
                      onClick={() => aprobarSolicitud(solicitud.id)}
                    >
                      <FaCheck /> Aprobar
                    </button>
                    <button
                      className="btn-rechazar"
                      onClick={() => rechazarSolicitud(solicitud.id)}
                    >
                      <FaTimes /> Rechazar
                    </button>
                    <button
                      className="btn-ver"
                      onClick={() => openDetailModal(solicitud)}
                    >
                      <FaEye /> Ver Detalles
                    </button>
                  </div>
                )}
                {solicitud.estado !== 'pendiente' && (
                  <div className="solicitud-info-aprobacion">
                    <p>
                      <strong>{solicitud.estado === 'aprobada' ? 'Aprobada' : 'Rechazada'} por:</strong>{' '}
                      {solicitud.aprobador_nombre || 'N/A'}
                    </p>
                    {solicitud.estado !== 'pendiente' && (
                      <div style={{ display: 'flex', gap: '8px', marginTop: '0.5rem' }}>
                        <button
                          className="btn-ver"
                          onClick={() => openDetailModal(solicitud)}
                          style={{ flex: 1 }}
                        >
                          <FaEye /> Ver Detalles
                        </button>
                        <button
                          onClick={() => eliminarSolicitudHistorial(solicitud.id)}
                          style={{
                            padding: '8px 12px',
                            backgroundColor: '#ff3b30',
                            color: '#fff',
                            border: 'none',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            fontWeight: 'bold',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            transition: 'background-color 0.2s',
                          }}
                          onMouseOver={(e) => e.target.style.backgroundColor = '#e03027'}
                          onMouseOut={(e) => e.target.style.backgroundColor = '#ff3b30'}
                          title="Eliminar de historial"
                        >
                          🗑️
                        </button>
                      </div>
                    )}
                    {solicitud.comentario_aprobacion && (
                      <p className="comentario-aprobacion">
                        <strong>Comentario:</strong> {solicitud.comentario_aprobacion}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Modal de Detalles */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Detalles de la Solicitud"
        className="modal-xl aprobaciones-detail-modal"
      >
        {selectedSolicitud && (
          <>
              <div className="aprobaciones-detail-section">
                <h3>Información General</h3>
                <p><strong>Usuario:</strong> {selectedSolicitud.usuario_nombre}</p>
                <p><strong>Contexto:</strong> {selectedSolicitud.contexto || 'General'}</p>
                <p><strong>Tipo:</strong> {getTipoContenido(selectedSolicitud)}</p>
                <p><strong>Estado:</strong> {getEstadoBadge(selectedSolicitud.estado)}</p>
                <p><strong>Fecha de solicitud:</strong> {new Date(selectedSolicitud.created_at).toLocaleString('es-CO')}</p>
              </div>

              {selectedSolicitud.descripcion && (
                <div className="aprobaciones-detail-section">
                  <h3>Descripción y Metadatos</h3>
                  <ParsedDescription description={selectedSolicitud.descripcion} cargoNameById={cargoNameById} />
                </div>
              )}

              {(() => {
                const datosSel = parseSolicitudDatos(selectedSolicitud.descripcion || '');
                const tipoSel = getTipoContenido(selectedSolicitud);
                const videoSrc =
                  tipoSel === 'curso'
                    ? (datosSel?.videoUrl || selectedSolicitud.archivo_url)
                    : selectedSolicitud.archivo_url;
                const hasArchivo =
                  !!selectedSolicitud.archivo_url ||
                  (tipoSel === 'curso' && (datosSel?.videoUrl || datosSel?.attachmentUrl));
                if (!hasArchivo) return null;

                const yt =
                  videoSrc && isProbableVideoUrl(videoSrc) ? getYouTubeEmbedSrc(videoSrc) : null;

                if (tipoSel === 'curso') {
                  return (
                    <div className="aprobaciones-detail-section">
                      <h3>Contenido del curso</h3>
                      {videoSrc && yt && (
                        <iframe
                          title="Vídeo del curso"
                          src={yt}
                          style={{ width: '100%', aspectRatio: '16/9', border: 'none', borderRadius: 8 }}
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      )}
                      {videoSrc && !yt && isProbableVideoUrl(videoSrc) && (
                        <video
                          src={videoSrc}
                          controls
                          className="detail-video"
                          style={{ width: '100%', maxHeight: 420 }}
                        />
                      )}
                      {videoSrc && !isProbableVideoUrl(videoSrc) && (
                        <p>
                          <a href={videoSrc} target="_blank" rel="noreferrer">
                            Abrir enlace del recurso
                          </a>
                        </p>
                      )}
                      {datosSel?.attachmentUrl && (
                        <div style={{ marginTop: 14 }}>
                          <p style={{ fontWeight: 600, marginBottom: 8 }}>Material adjunto</p>
                          <button
                            type="button"
                            className="btn-ver"
                            onClick={() =>
                              setDocPreview({
                                open: true,
                                url: datosSel.attachmentUrl,
                                name: datosSel.attachmentName || 'Adjunto',
                              })
                            }
                          >
                            Ver adjunto (PDF u otro formato)
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }

                if (tipoSel === 'foto') {
                  return (
                    <div className="aprobaciones-detail-section">
                      <h3>Archivo</h3>
                      <img src={selectedSolicitud.archivo_url} alt="Evidencia" className="detail-image" />
                    </div>
                  );
                }

                if (tipoSel === 'video') {
                  return (
                    <div className="aprobaciones-detail-section">
                      <h3>Archivo</h3>
                      {yt ? (
                        <iframe
                          title="Vídeo"
                          src={yt}
                          style={{ width: '100%', aspectRatio: '16/9', border: 'none', borderRadius: 8 }}
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      ) : (
                        <video src={selectedSolicitud.archivo_url} controls className="detail-video" />
                      )}
                    </div>
                  );
                }

                return (
                  <div className="aprobaciones-detail-section">
                    <h3>Archivo</h3>
                    <div className="detail-documento">
                      <FaFileAlt size={60} />
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center' }}>
                        <span style={{ fontWeight: 600 }}>{selectedSolicitud.archivo_nombre || 'Documento'}</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleDownload(selectedSolicitud.archivo_url, selectedSolicitud.archivo_nombre)
                          }
                          className="btn-ver"
                          style={{
                            padding: '8px 16px',
                            fontSize: '0.9rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          <FaFileAlt /> Descargar Archivo
                        </button>
                        <button
                          type="button"
                          className="btn-ver"
                          style={{
                            padding: '8px 16px',
                            fontSize: '0.9rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                          onClick={() =>
                            setDocPreview({
                              open: true,
                              url: selectedSolicitud.archivo_url,
                              name: selectedSolicitud.archivo_nombre || 'Documento',
                            })
                          }
                        >
                          <FaEye /> Previsualizar
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {selectedSolicitud.estado === 'pendiente' && (
                <div className="detail-actions">
                  <button
                    className="btn-aprobar"
                    onClick={() => aprobarSolicitud(selectedSolicitud.id)}
                  >
                    <FaCheck /> Aprobar
                  </button>
                  <button
                    className="btn-rechazar"
                    onClick={() => rechazarSolicitud(selectedSolicitud.id)}
                  >
                    <FaTimes /> Rechazar
                  </button>
                </div>
              )}

              {selectedSolicitud.estado !== 'pendiente' && (
                <div className="aprobaciones-detail-section">
                  <h3>Información de Aprobación</h3>
                  <p><strong>Aprobado por:</strong> {selectedSolicitud.aprobador_nombre || 'N/A'}</p>
                  <p><strong>Fecha:</strong> {selectedSolicitud.fecha_aprobacion ? new Date(selectedSolicitud.fecha_aprobacion).toLocaleString('es-CO') : 'N/A'}</p>
                  {selectedSolicitud.comentario_aprobacion && (
                    <p><strong>Comentario:</strong> {selectedSolicitud.comentario_aprobacion}</p>
                  )}
                </div>
              )}
          </>
        )}
      </Modal>

      <DocPreviewModal
        isOpen={docPreview.open}
        onClose={() => setDocPreview((p) => ({ ...p, open: false }))}
        fileUrl={docPreview.url}
        fileName={docPreview.name}
      />
    </div>
  );
};

export default AdminAprobaciones;
