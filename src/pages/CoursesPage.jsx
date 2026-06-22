import React, { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import "./CoursesPage.css";
import { BACKEND_URL } from '../utils/api';
import { downloadAttachment } from '../utils/downloadAttachment';
import { getCourseStatusDisplay } from '../utils/courseProgressStatus';
import { Search, BookOpen, Clock, RotateCcw, Play, ChevronDown, ChevronRight, FileText } from "lucide-react";

const CoursesPage = () => {
  const [courses, setCourses] = useState([]);
  const [progressByCourseId, setProgressByCourseId] = useState({});
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  /** carpetas expandidas por defecto; false = colapsada */
  const [expandedFolders, setExpandedFolders] = useState({});

  const navigate = useNavigate();

  useEffect(() => {
    // Redirigir a Home si el usuario acaba de iniciar sesión
    if (window.location.pathname === "/coursespage") {
      window.location.href = "/home";
      return;
    }

    loadCourses();
  }, []);

  // Función para cargar cursos (refactorizada)
  const loadCourses = async () => {
    try {
      const user = JSON.parse(localStorage.getItem("user"));
      const token = localStorage.getItem("authToken");

      if (!user || !user.rol || !token) {
        alert("⚠️ Debes iniciar sesión.");
        navigate("/login", { replace: true });
        return;
      }

      setLoading(true);
      const rol = user.rol;
      const headers = { Authorization: `Bearer ${token}` };

      const [coursesRes, progressRes] = await Promise.all([
        fetch(`${BACKEND_URL}/api/courses?rol=${encodeURIComponent(rol)}`, { headers }),
        fetch(`${BACKEND_URL}/api/progress`, { headers }),
      ]);

      if (coursesRes.status === 401 || progressRes.status === 401) {
        alert("⚠️ Sesión expirada. Inicia sesión nuevamente.");
        localStorage.removeItem("authToken");
        localStorage.removeItem("user");
        navigate("/login", { replace: true });
        return;
      }

      const data = await coursesRes.json();
      if (data.success) {
        setCourses(data.courses);
      } else {
        alert("Error al cargar cursos");
      }

      const progressData = await progressRes.json();
      if (progressData.success && Array.isArray(progressData.progress)) {
        const byCourse = {};
        progressData.progress.forEach((p) => {
          byCourse[Number(p.course_id)] = {
            course_id: p.course_id,
            progress_id: p.id,
            video_completed: p.video_completed,
            evaluation_score: p.evaluation_score,
            evaluation_total: p.evaluation_total,
            evaluation_status: p.evaluation_status,
            attempts_used: p.attempts_used,
          };
        });
        setProgressByCourseId(byCourse);
      } else {
        setProgressByCourseId({});
      }
    } catch (err) {
      console.error("Error loading courses:", err);
    } finally {
      setLoading(false);
    }
  };

  // Lógica de filtrado y paginación (ordenados por carpeta)
  const filteredCourses = useMemo(() => {
    return courses.filter((course) =>
      course.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      course.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (course.folderName && course.folderName.toLowerCase().includes(searchTerm.toLowerCase()))
    );
  }, [courses, searchTerm]);

  const sortedFiltered = useMemo(() => {
    return [...filteredCourses].sort((a, b) => {
      const fa = (a.folderName || "Sin carpeta").toLowerCase();
      const fb = (b.folderName || "Sin carpeta").toLowerCase();
      if (fa !== fb) return fa.localeCompare(fb);
      return (a.title || "").localeCompare(b.title || "");
    });
  }, [filteredCourses]);

  const groupedByFolder = useMemo(() => {
    const order = [];
    const byKey = new Map();
    for (const course of sortedFiltered) {
      const folderLabel = course.folderName || "Sin carpeta";
      const folderKey =
        course.folderId != null && course.folderId !== undefined
          ? `f-${course.folderId}`
          : "sin-carpeta";
      if (!byKey.has(folderKey)) {
        byKey.set(folderKey, { folderKey, folderLabel, courses: [] });
        order.push(folderKey);
      }
      byKey.get(folderKey).courses.push(course);
    }
    return order.map((k) => byKey.get(k));
  }, [sortedFiltered]);

  const isFolderExpanded = (folderKey) => expandedFolders[folderKey] !== false;

  const toggleFolder = (folderKey) => {
    setExpandedFolders((prev) => {
      const open = prev[folderKey] !== false;
      return { ...prev, [folderKey]: !open };
    });
  };

  const attachmentUrl = (course) => course.attachmentUrl || course.attachment_url;
  const attachmentName = (course) => course.attachmentName || course.attachment_name;

  return (
    <div className="courses-body">
      <div className="courses-page">
        <header className="courses-header">
          <h1>Cursos Disponibles</h1>
          <p className="subtitle">Explora nuestro catálogo de capacitación seleccionado para tu cargo.</p>
        </header>

        <div className="courses-controls">
          <div className="search-wrapper">
            <Search className="search-icon" size={20} />
            <input
              type="text"
              placeholder="Buscar por título, descripción o carpeta..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
              }}
            />
          </div>
        </div>

        {loading ? (
          <div className="courses-loading">
            <div className="spinner"></div>
            <p>Cargando cursos...</p>
          </div>
        ) : (
          <>
            {groupedByFolder.length === 0 ? (
              <div className="no-courses-found">
                <BookOpen size={48} opacity={0.5} />
                <p>No se encontraron cursos que coincidan con tu búsqueda.</p>
                {searchTerm && (
                  <button type="button" onClick={() => setSearchTerm("")} className="btn-clear">Limpiar búsqueda</button>
                )}
              </div>
            ) : (
              <div className="courses-folders-root">
                {groupedByFolder.map((group) => {
                  const open = isFolderExpanded(group.folderKey);
                  return (
                    <section key={group.folderKey} className="courses-folder-section">
                      <button
                        type="button"
                        className="courses-folder-toggle"
                        onClick={() => toggleFolder(group.folderKey)}
                        aria-expanded={open}
                      >
                        <span className="courses-folder-toggle-icon">
                          {open ? <ChevronDown size={22} /> : <ChevronRight size={22} />}
                        </span>
                        <span className="courses-folder-toggle-title">{group.folderLabel}</span>
                        <span className="courses-folder-toggle-count">{group.courses.length}</span>
                      </button>

                      {open && (
                        <div className="courses-container courses-folder-grid">
                          {group.courses.map((course) => {
                            const status = getCourseStatusDisplay(progressByCourseId[course.id]);
                            return (
                            <div key={course.id} className="course-card compact-card">
                              <div className="course-card-image">
                                {(() => {
                                  const videoUrl = course.videoUrl || course.video_url;
                                  if (!videoUrl || videoUrl.trim() === "") {
                                    return (
                                      <div className="no-video-thumb">
                                        <BookOpen size={40} />
                                        <span>Sin video</span>
                                      </div>
                                    );
                                  }

                                  if (videoUrl.includes("youtube.com/") || videoUrl.includes("youtu.be/")) {
                                    const videoId = videoUrl.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/))([^?&]+)/)?.[1];
                                    return videoId ? (
                                      <img src={`https://img.youtube.com/vi/${videoId}/mqdefault.jpg`} alt={course.title} />
                                    ) : (
                                      <div className="video-placeholder"><Play size={30} /></div>
                                    );
                                  }

                                  return <div className="video-placeholder"><Play size={30} /></div>;
                                })()}
                                <div className="play-overlay"><Play size={40} fill="white" /></div>
                              </div>

                              <div className="course-card-content">
                                <div className="course-card-title-row">
                                  <h3>{course.title}</h3>
                                  <span
                                    className={`course-status-badge ${status.className}`}
                                    title={`Estado: ${status.label}`}
                                  >
                                    {status.label}
                                  </span>
                                </div>
                                <p className="description-short">{course.description}</p>

                                <div className="course-metadata">
                                  <span title="Tiempo límite"><Clock size={16} /> {course.timeLimit || course.time_limit} min</span>
                                  <span title="Intentos permitidos"><RotateCcw size={16} /> {course.attempts} intentos</span>
                                </div>

                                {attachmentUrl(course) ? (
                                  <a
                                    className="course-doc-link"
                                    href={attachmentUrl(course)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      downloadAttachment(
                                        attachmentUrl(course),
                                        attachmentName(course) || 'material_curso',
                                        course.attachmentMimetype || course.attachment_mimetype
                                      );
                                    }}
                                  >
                                    <FileText size={16} />
                                    {attachmentName(course) || "Material PDF / Word"}
                                  </a>
                                ) : null}

                                <button type="button" className="btn-view-course" onClick={() => navigate(`/detail/${course.id}`)}>
                                  Ver curso
                                </button>
                              </div>
                            </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default CoursesPage;

