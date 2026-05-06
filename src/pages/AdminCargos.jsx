import React, { useState, useEffect } from 'react';
import { FaPlus, FaEdit, FaTrash, FaEye, FaDownload, FaUsers, FaGraduationCap, FaFileAlt, FaChartLine, FaTasks } from 'react-icons/fa';
import Modal from '../components/Modal';
import './AdminCargos.css';
import { BACKEND_URL } from '../utils/api';

const API_URL = BACKEND_URL;

// Lista de cargos predefinidos para farmacia
const CARGOS_PREDEFINIDOS = [
  { nombre: 'Farmacéutico', descripcion: 'Responsable de la dispensación de medicamentos, asesoramiento farmacéutico y supervisión del inventario de medicamentos.' },
  { nombre: 'Técnico Farmacéutico', descripcion: 'Auxiliar del farmacéutico en la preparación y dispensación de medicamentos, manejo de inventario y atención al cliente.' },
  { nombre: 'Gerente de Farmacia', descripcion: 'Responsable de la administración general de la farmacia, gestión de personal, inventarios y cumplimiento normativo.' },
  { nombre: 'Cajero', descripcion: 'Encargado del cobro de medicamentos y productos, manejo de caja registradora y atención al cliente en el punto de venta.' },
  { nombre: 'Auxiliar de Farmacia', descripcion: 'Apoyo en tareas administrativas, organización de productos, limpieza y mantenimiento del área de ventas.' },
  { nombre: 'Supervisor de Turno', descripcion: 'Responsable de supervisar las operaciones durante su turno, coordinar al personal y asegurar el cumplimiento de procedimientos.' },
  { nombre: 'Especialista en Inventario', descripcion: 'Encargado del control de stock, recepción de mercancías, verificación de vencimientos y rotación de productos.' },
  { nombre: 'Asesor Comercial', descripcion: 'Responsable de promoción de productos, asesoramiento a clientes sobre medicamentos y productos de salud.' },
  { nombre: 'Contador', descripcion: 'Encargado de la contabilidad de la farmacia, manejo de facturación, reportes financieros y cumplimiento tributario.' },
  { nombre: 'Administrador', descripcion: 'Responsable de la administración general, recursos humanos, políticas internas y coordinación con proveedores.' },
  { nombre: 'Atención al Cliente', descripcion: 'Especialista en atención al cliente, resolución de consultas, quejas y sugerencias de los usuarios de la farmacia.' },
  { nombre: 'Operativo', descripcion: 'Personal operativo encargado de tareas generales de apoyo, logística y mantenimiento de la farmacia.' },
  { nombre: 'Compras', descripcion: 'Responsable de la gestión de compras, negociación con proveedores, evaluación de productos y gestión de contratos.' },
  { nombre: 'Marketing', descripcion: 'Encargado de estrategias de marketing, promociones, publicidad y desarrollo de campañas para la farmacia.' },
  { nombre: 'Sistemas', descripcion: 'Responsable del mantenimiento de sistemas informáticos, software de farmacia y soporte técnico.' }
];

const AdminCargos = () => {
  const [cargos, setCargos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [editingCargo, setEditingCargo] = useState(null);
  const [selectedCargo, setSelectedCargo] = useState(null);
  const [cargoMetrics, setCargoMetrics] = useState(null);
  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);

  // Estados para el formulario de creación
  const [nombre, setNombre] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  const [filteredCargos, setFilteredCargos] = useState([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  // Estados para el formulario de edición
  const [editNombre, setEditNombre] = useState('');
  const [editDescripcion, setEditDescripcion] = useState('');

  useEffect(() => {
    fetchCargos();
  }, []);

  // Efecto para cerrar el dropdown cuando se hace clic fuera
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (showDropdown && !event.target.closest('.dropdown-container') && !event.target.closest('.dropdown-list')) {
        setShowDropdown(false);
      }
    };

    if (showDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showDropdown]);

  const fetchCargos = async () => {
    try {
      const token = localStorage.getItem('authToken');
      const response = await fetch(`${API_URL}/api/cargos`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        setCargos(data.cargos || []);
      } else {
        const errorData = await response.json();
      }
    } catch (error) {
    } finally {
      setLoading(false);
    }
  };

  const fetchCargoMetrics = async (cargoId) => {
    setLoadingMetrics(true);
    try {
      const token = localStorage.getItem('authToken');
      const response = await fetch(`${API_URL}/api/cargos/${cargoId}/metrics`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        if (data.success) {
          setCargoMetrics(data.metrics);
        } else {
          setCargoMetrics(null);
        }
      } else {
        setCargoMetrics(null);
      }
    } catch (error) {
      setCargoMetrics(null);
    } finally {
      setLoadingMetrics(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!nombre.trim() || !descripcion.trim()) {
      alert('Por favor completa todos los campos');
      return;
    }

    // Verificar si el cargo ya existe
    if (cargoExists(nombre.trim())) {
      alert('⚠️ Este cargo ya está creado. No se puede crear nuevamente.');
      return;
    }

    try {
      const token = localStorage.getItem('authToken');

      const response = await fetch(`${API_URL}/api/cargos`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          nombre: nombre.trim(),
          descripcion: descripcion.trim()
        })
      });

      if (response.ok) {
        const data = await response.json();
        alert(data.message);
        setModalOpen(false);
        resetForm();
        fetchCargos();
      } else {
        const errorData = await response.json();
        alert(errorData.message || 'Error creando cargo');
      }
    } catch (error) {
      alert('Error interno del servidor');
    }
  };

  const handleEdit = async (e) => {
    e.preventDefault();

    if (!editNombre.trim() || !editDescripcion.trim()) {
      alert('Por favor completa todos los campos');
      return;
    }

    try {
      const token = localStorage.getItem('authToken');
      const response = await fetch(`${API_URL}/api/cargos/${editingCargo.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          nombre: editNombre.trim(),
          descripcion: editDescripcion.trim()
        })
      });

      if (response.ok) {
        const data = await response.json();
        alert(data.message);
        setEditModalOpen(false);
        setEditingCargo(null);
        fetchCargos();
      } else {
        const errorData = await response.json();
        alert(errorData.message || 'Error actualizando cargo');
      }
    } catch (error) {
      alert('Error interno del servidor');
    }
  };

  const handleDelete = async (id) => {
    if (!confirm('¿Estás seguro de que quieres ELIMINAR este cargo? Esta acción no se puede deshacer.')) {
      return;
    }
    if (!confirm('Advertencia: Se desactivarán los usuarios del cargo, se eliminarán cursos/preguntas/progresos asociados, se quitarán asignaciones de documentos por este rol y se borrarán documentos huérfanos no globales. ¿Deseas continuar?')) {
      return;
    }

    try {
      const token = localStorage.getItem('authToken');
      const response = await fetch(`${API_URL}/api/cargos/${id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        alert(data.message);
        fetchCargos();
      } else {
        const errorData = await response.json();
        alert(errorData.message || 'Error eliminando cargo');
      }
    } catch (error) {
      alert('Error interno del servidor');
    }
  };

  const openEditModal = (cargo) => {
    setEditingCargo(cargo);
    setEditNombre(cargo.nombre);
    setEditDescripcion(cargo.descripcion);
    setEditModalOpen(true);
  };

  const openDetailModal = async (cargo) => {
    setSelectedCargo(cargo);
    setCargoMetrics(null); // Resetear métricas anteriores
    setDetailModalOpen(true);
    await fetchCargoMetrics(cargo.id);
  };

  const resetForm = () => {
    setNombre('');
    setDescripcion('');
    setShowDropdown(false);
    setFilteredCargos([]);
    setDropdownOpen(false);
  };

  // Función para verificar si un cargo ya existe
  const cargoExists = (cargoNombre) => {
    return cargos.some(cargo =>
      cargo.nombre.toLowerCase() === cargoNombre.toLowerCase()
    );
  };

  // Función para combinar cargos predefinidos con los existentes
  const getCombinedCargos = () => {
    // Convertir cargos existentes al formato de los predefinidos
    const existingCargos = cargos.map(cargo => ({
      nombre: cargo.nombre,
      descripcion: cargo.descripcion,
      isCreated: true // Marcar como ya creado
    }));

    // Obtener cargos predefinidos que NO estén creados
    const availableCargos = CARGOS_PREDEFINIDOS.filter(predefined =>
      !cargoExists(predefined.nombre)
    ).map(cargo => ({
      ...cargo,
      isCreated: false // Marcar como disponible
    }));

    // Combinar disponibles y ya creados
    return [...availableCargos, ...existingCargos];
  };

  // Función para manejar el input y mostrar la lista
  const handleNombreChange = (e) => {
    const value = e.target.value;
    setNombre(value);

    const allCargos = getCombinedCargos();

    if (value.length > 0) {
      // Filtrar cargos según el texto ingresado
      const filtered = allCargos.filter(cargo =>
        cargo.nombre.toLowerCase().includes(value.toLowerCase())
      );
      setFilteredCargos(filtered);
      // Si hay texto, mostrar el dropdown solo si hay resultados
      setShowDropdown(filtered.length > 0);
      setDropdownOpen(filtered.length > 0);
    } else {
      // Si no hay texto, mostrar todos los cargos disponibles
      setFilteredCargos(allCargos);
      setShowDropdown(true);
      setDropdownOpen(true);
    }
  };

  // Función para mostrar la lista cuando se hace focus en el input
  const handleInputFocus = () => {
    if (filteredCargos.length === 0) {
      const allCargos = getCombinedCargos();
      setFilteredCargos(allCargos);
    }
    setShowDropdown(true);
    setDropdownOpen(true);
  };

  // Función para seleccionar un cargo de la lista
  const selectCargo = (cargo) => {
    // Verificar si el cargo ya existe
    if (cargoExists(cargo.nombre)) {
      alert('⚠️ Este cargo ya está creado. No se puede crear nuevamente.');
      return;
    }

    setNombre(cargo.nombre);
    setDescripcion(cargo.descripcion);
    setShowDropdown(false);
    setFilteredCargos([]);
    setDropdownOpen(false);
  };

  // Función para cerrar el dropdown
  const closeDropdown = () => {
    setTimeout(() => {
      setShowDropdown(false);
      setDropdownOpen(false);
    }, 200);
  };

  if (loading) {
    return (
      <div className="admin-cargos-container">
        <div className="loading">Cargando cargos...</div>
      </div>
    );
  }

  return (
    <div className="admin-cargos-container">
      <div className="admin-cargos-header">
        <h1>Gestión de Cargos</h1>
        <p>Administra los cargos y departamentos de la empresa</p>
      </div>

      <div className="admin-cargos-actions">
        <button
          className="btn-primary"
          onClick={() => setModalOpen(true)}
        >
          <FaPlus /> Crear Nuevo Cargo
        </button>
      </div>

      <div className="admin-cargos-content">
        { }
        <div className="cargos-grid">
          {cargos.map((cargo) => (
            <div key={cargo.id} className="cargo-card" onClick={() => openDetailModal(cargo)}>
              <div className="cargo-header">
                <h3>{cargo.nombre}</h3>
              </div>

              <div className="cargo-body">
                <p className="cargo-description">{cargo.descripcion}</p>
                <div className="cargo-details">
                  <span className="created-date">
                    Creado: {new Date(cargo.created_at).toLocaleDateString('es-CO')}
                  </span>
                </div>
              </div>

              <div className="cargo-footer">
                <div className="cargo-action-buttons">
                  <button
                    className="btn-action btn-progress"
                    onClick={(e) => {
                      e.stopPropagation();
                      openDetailModal(cargo);
                    }}
                    title="Ver progreso y métricas"
                  >
                    <FaChartLine /> Ver Progreso
                  </button>
                  <button
                    className="btn-action btn-edit-task"
                    onClick={(e) => {
                      e.stopPropagation();
                      openEditModal(cargo);
                    }}
                    title="Editar cargo"
                  >
                    <FaTasks /> Editar
                  </button>
                  <button
                    className="btn-action btn-delete-task"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(cargo.id);
                    }}
                    title="Eliminar cargo"
                  >
                    <FaTrash /> Eliminar
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        {cargos.length === 0 && (
          <div className="no-cargos">
            <p>No hay cargos configurados</p>
            <button
              className="btn-primary"
              onClick={() => setModalOpen(true)}
            >
              <FaPlus /> Crear Primer Cargo
            </button>
          </div>
        )}
      </div>

      {/* Modal para crear cargo */}
      <Modal isOpen={modalOpen} onClose={() => setModalOpen(false)} className="modal-xl cargo-modal">
        <div className="modal-header">
          <h2>Crear Nuevo Cargo</h2>
        </div>
        <div className="modal-content">
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="nombre">Nombre del Cargo *</label>
              <small className="form-help">
                💡 Escribe para buscar en la lista o crear un nuevo cargo. Los cargos ya creados aparecen en amarillo y no se pueden seleccionar.
              </small>
              <div className="dropdown-container">
                <input
                  type="text"
                  id="nombre"
                  value={nombre}
                  onChange={handleNombreChange}
                  onFocus={handleInputFocus}
                  onBlur={closeDropdown}
                  placeholder="Escribe para buscar o crear un nuevo cargo"
                  required
                  autoComplete="off"
                />
                {showDropdown && filteredCargos.length > 0 && (
                  <div className="dropdown-list">
                    {filteredCargos.map((cargo, index) => {
                      // Verificar si el cargo ya existe (usar isCreated si está disponible, sino verificar)
                      const exists = cargo.isCreated !== undefined ? cargo.isCreated : cargoExists(cargo.nombre);

                      return (
                        <div
                          key={index}
                          className={`dropdown-item ${exists ? 'existing-disabled' : 'available'}`}
                          onClick={() => !exists && selectCargo(cargo)}
                          style={{
                            cursor: exists ? 'not-allowed' : 'pointer',
                            opacity: exists ? 0.6 : 1
                          }}
                        >
                          <div className="cargo-name">
                            {cargo.nombre}
                            {exists && <span className="cargo-badge-existing">Ya creado</span>}
                            {!exists && <span className="cargo-badge-available">Disponible</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className={`form-group form-group-description ${dropdownOpen ? 'dropdown-open' : ''}`}>
              <label htmlFor="descripcion">Descripción *</label>
              <textarea
                id="descripcion"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Describe las responsabilidades del cargo"
                rows="3"
                required
              />
            </div>

            <div className="form-actions">
              <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
                Cancelar
              </button>
              <button type="submit" className="btn-primary">
                Crear Cargo
              </button>
            </div>
          </form>
        </div>
      </Modal>

      {/* Modal para editar cargo */}
      <Modal isOpen={editModalOpen} onClose={() => setEditModalOpen(false)} className="modal-xl cargo-modal cargo-edit-modal">
        <div className="modal-header">
          <h2>Editar Cargo</h2>
        </div>
        <div className="modal-content">
          <form onSubmit={handleEdit}>
            <div className="form-group">
              <label htmlFor="editNombre">Nombre del Cargo *</label>
              <input
                type="text"
                id="editNombre"
                value={editNombre}
                onChange={(e) => setEditNombre(e.target.value)}
                placeholder="Ej: Gerente de Ventas"
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="editDescripcion">Descripción *</label>
              <textarea
                id="editDescripcion"
                value={editDescripcion}
                onChange={(e) => setEditDescripcion(e.target.value)}
                placeholder="Describe las responsabilidades del cargo"
                rows="3"
                required
              />
            </div>

            <div className="form-actions">
              <button type="button" onClick={() => setEditModalOpen(false)} className="btn-secondary">
                Cancelar
              </button>
              <button type="submit" className="btn-primary">
                Actualizar Cargo
              </button>
            </div>
          </form>
        </div>
      </Modal>

      {/* Modal para detalles del cargo */}
      <Modal isOpen={detailModalOpen} onClose={() => setDetailModalOpen(false)} className="modal-xl cargo-modal">
        <div className="modal-header">
          <h2>Detalles del Cargo: {selectedCargo?.nombre}</h2>
        </div>
        <div className="modal-content">
          {selectedCargo && (
            <div className="cargo-details-modal">
              <div className="cargo-info">
                <h3>{selectedCargo.nombre}</h3>
                <p className="description">{selectedCargo.descripcion}</p>
                <p className="created-date">
                  <strong>Creado:</strong> {new Date(selectedCargo.created_at).toLocaleDateString('es-CO')}
                </p>
              </div>

              <div className="cargo-metrics">
                <h4>📊 Métricas del Cargo</h4>
                {loadingMetrics ? (
                  <div className="loading-metrics">
                    <div className="loading-spinner"></div>
                    <span>Cargando métricas...</span>
                  </div>
                ) : cargoMetrics ? (
                  <>
                    <div className="metrics-grid">
                      <div className="metric-card">
                        <FaUsers className="metric-icon" />
                        <div className="metric-content">
                          <span className="metric-value">{cargoMetrics.totalUsuarios || 0}</span>
                          <span className="metric-label">Usuarios</span>
                        </div>
                      </div>

                      <div className="metric-card">
                        <FaGraduationCap className="metric-icon" />
                        <div className="metric-content">
                          <span className="metric-value">{cargoMetrics.totalCursos || 0}</span>
                          <span className="metric-label">Cursos</span>
                        </div>
                      </div>

                      <div className="metric-card">
                        <FaFileAlt className="metric-icon" />
                        <div className="metric-content">
                          <span className="metric-value">{cargoMetrics.totalDocumentos || 0}</span>
                          <span className="metric-label">Documentos</span>
                        </div>
                      </div>

                      <div className="metric-card">
                        <div className="metric-content">
                          <span className="metric-value">{Math.round(cargoMetrics.promedioProgreso || 0)}%</span>
                          <span className="metric-label">Progreso Promedio</span>
                        </div>
                      </div>
                    </div>

                    {cargoMetrics.promedioProgreso > 0 && (
                      <div className="progress-bar-container">
                        <div className="progress-bar">
                          <div
                            className="progress-fill"
                            style={{ width: `${Math.min(cargoMetrics.promedioProgreso, 100)}%` }}
                          ></div>
                        </div>
                        <span className="progress-text">
                          Progreso general del cargo: {Math.round(cargoMetrics.promedioProgreso)}%
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="no-metrics">
                    <span>❌ No se pudieron cargar las métricas</span>
                  </div>
                )}
              </div>


            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};

export default AdminCargos;
