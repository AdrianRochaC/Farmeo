/** Limpia el rol guardado en usuario (a veces viene como JSON/array). */

export function cleanRol(rol) {

  if (rol == null) return '';

  let r = String(rol);

  if (r.startsWith('["') && r.endsWith('"]')) r = r.slice(2, -2);

  if (r.startsWith('[') && r.endsWith(']')) r = r.slice(1, -1);

  return r.replace(/"/g, '').trim();

}



export function getCargoIdsForUser(user, cargosLista = []) {

  return resolveUserCargoIds(user, cargosLista);

}



/** Todos los cargo_id del usuario (rol + cargo_id + cargo_nombre). */

export function resolveUserCargoIds(user, cargosLista = []) {

  const ids = new Set();

  const rolName = cleanRol(user?.rol);



  if (rolName && Array.isArray(cargosLista)) {

    cargosLista.forEach((c) => {

      const nombre = String(c.nombre || '').trim();

      if (

        nombre === rolName ||

        nombre.toLowerCase() === rolName.toLowerCase()

      ) {

        ids.add(Number(c.id));

      }

    });

  }



  if (user?.cargo_id != null && user.cargo_id !== '') {

    ids.add(Number(user.cargo_id));

  }



  if (user?.cargo_nombre && Array.isArray(cargosLista)) {

    const cn = String(user.cargo_nombre).trim().toLowerCase();

    cargosLista.forEach((c) => {

      if (String(c.nombre || '').trim().toLowerCase() === cn) {

        ids.add(Number(c.id));

      }

    });

  }



  return [...ids];

}



export function getAssignedCourseIdsForUser(user, assignments, cargosLista = []) {

  const courseIds = new Set();

  const cargoIds = resolveUserCargoIds(user, cargosLista);

  const userLabel = String(user.cargo_nombre || cleanRol(user?.rol) || '')

    .trim()

    .toLowerCase();



  if (!Array.isArray(assignments)) return courseIds;



  assignments.forEach((a) => {

    const courseId = Number(a.course_id);

    const cargoId = Number(a.cargo_id);

    if (!courseId) return;



    if (cargoIds.includes(cargoId)) {

      courseIds.add(courseId);

      return;

    }



    if (userLabel && Array.isArray(cargosLista) && cargosLista.length) {

      const cargo = cargosLista.find((c) => Number(c.id) === cargoId);

      if (cargo && String(cargo.nombre || '').trim().toLowerCase() === userLabel) {

        courseIds.add(courseId);

      }

    }

  });



  return courseIds;

}



/** ¿Hay actividad en course_progress? (id, video, intentos o evaluación) */

export function hasProgressActivity(row) {

  if (!row) return false;

  const pid = row.progress_id ?? row.id;

  const hasProgressId = pid != null && pid !== '' && Number(pid) > 0;

  const videoDone = Number(row.video_completed) === 1;

  const evalTotal = Number(row.evaluation_total) || 0;

  const hasEval = evalTotal > 0;

  const evalStatus = String(row.evaluation_status || '').toLowerCase();

  return (

    hasProgressId ||

    Number(row.attempts_used) > 0 ||

    videoDone ||

    (hasEval && row.evaluation_score != null && row.evaluation_score !== '') ||

    evalStatus === 'reprobado' ||

    evalStatus === 'pendiente'

  );

}



export function hasProgressRecord(row) {

  return hasProgressActivity(row);

}



/** Clasifica el estado (alineado con el backend). */

export function classifyCourseProgress(curso) {

  if (!hasProgressActivity(curso)) return 'sinEmpezar';

  const videoDone = Number(curso?.video_completed) === 1;

  const evalTotal = Number(curso?.evaluation_total) || 0;

  const hasEval = evalTotal > 0;

  const evalStatus = String(curso?.evaluation_status || '').toLowerCase();

  if (videoDone && (!hasEval || evalStatus === 'aprobado')) return 'completados';

  return 'enProgreso';

}



export const COURSE_STATUS_DISPLAY = {

  sinEmpezar: { label: 'Sin empezar', className: 'course-status-sin-empezar' },

  enProgreso: { label: 'En progreso', className: 'course-status-en-progreso' },

  completados: { label: 'Completado', className: 'course-status-completado' },

};



export function getCourseStatusDisplay(progressRow) {

  const estado = classifyCourseProgress(

    progressRow || {

      progress_id: null,

      video_completed: 0,

      attempts_used: 0,

    }

  );

  return { estado, ...COURSE_STATUS_DISPLAY[estado] };

}



function filterProgressRowsForUser(user, progressRows) {

  return progressRows.filter(

    (p) =>

      (p.user_id != null && String(p.user_id) === String(user.id)) ||

      String(p.nombre || '').trim().toLowerCase() ===

        String(user.nombre || '').trim().toLowerCase()

  );

}



function progressRowToStatusFields(row) {

  return {

    progress_id: row?.progress_id ?? row?.id ?? null,

    video_completed: row?.video_completed,

    evaluation_score: row?.evaluation_score,

    evaluation_total: row?.evaluation_total,

    evaluation_status: row?.evaluation_status,

    attempts_used: row?.attempts_used,

  };

}



function progressRowScore(row) {

  if (!row) return 0;

  let s = 0;

  const pid = row.progress_id ?? row.id;

  if (pid != null && Number(pid) > 0) s += 100;

  if (Number(row.video_completed) === 1) s += 50;

  if (Number(row.attempts_used) > 0) s += 20;

  if (row.evaluation_score != null && row.evaluation_score !== '') s += 15;

  if (row.evaluation_status) s += 10;

  return s;

}



export function countCourseStatusesForChart(user, progressRows, assignments, cargosLista = []) {

  const userRows = filterProgressRowsForUser(user, progressRows);

  const progressByCourse = {};

  userRows.forEach((row) => {

    if (row.course_id == null) return;

    const cid = Number(row.course_id);

    const prev = progressByCourse[cid];

    if (!prev || progressRowScore(row) > progressRowScore(prev)) {

      progressByCourse[cid] = row;

    }

  });



  const courseIds = getAssignedCourseIdsForUser(user, assignments, cargosLista);

  userRows.forEach((row) => {

    if (row.course_id != null) courseIds.add(Number(row.course_id));

  });



  let sinEmpezar = 0;

  let enProgreso = 0;

  let completados = 0;



  courseIds.forEach((courseId) => {

    const row = progressByCourse[courseId];

    const estado = row

      ? getCourseStatusDisplay(progressRowToStatusFields(row)).estado

      : 'sinEmpezar';

    if (estado === 'completados') completados += 1;

    else if (estado === 'enProgreso') enProgreso += 1;

    else sinEmpezar += 1;

  });



  return { sinEmpezar, enProgreso, completados, total: courseIds.size };

}



export function countCourseStatusesForUser(user, progressRows, assignments, cargosLista = []) {

  return countCourseStatusesForChart(user, progressRows, assignments, cargosLista);

}


