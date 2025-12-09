// HTTP API route handlers

import { db } from "../db";

// Health check
export const healthRoute = new Response("OK");

// Statistics
export function getStats() {
  const stats = {
    studies:
      (db.query("SELECT COUNT(*) as count FROM studies").get() as any)
        ?.count || 0,
    series:
      (db.query("SELECT COUNT(*) as count FROM series").get() as any)
        ?.count || 0,
    instances:
      (db.query("SELECT COUNT(*) as count FROM instances").get() as any)
        ?.count || 0,
  };
  return Response.json(stats);
}

// List all studies
export function getStudies(req: Request) {
  const url = new URL(req.url);
  const limit = Number(url.searchParams.get("limit")) || 100;
  const offset = Number(url.searchParams.get("offset")) || 0;

  const studies = db
    .query(
      `
      SELECT s.*,
        (SELECT COUNT(*) FROM series WHERE study_instance_uid = s.study_instance_uid) as series_count,
        (SELECT COUNT(*) FROM instances WHERE study_instance_uid = s.study_instance_uid) as instance_count
      FROM studies s
      ORDER BY s.created_at DESC
      LIMIT ? OFFSET ?
    `
    )
    .all(limit, offset);

  return Response.json(studies);
}

// Get a specific study
export function getStudy(req: Request & { params: { studyUid: string } }) {
  const { studyUid } = req.params;
  const study = db
    .query(
      `
      SELECT s.*,
        (SELECT COUNT(*) FROM series WHERE study_instance_uid = s.study_instance_uid) as series_count,
        (SELECT COUNT(*) FROM instances WHERE study_instance_uid = s.study_instance_uid) as instance_count
      FROM studies s
      WHERE s.study_instance_uid = ?
    `
    )
    .get(studyUid);

  if (!study) {
    return Response.json({ error: "Study not found" }, { status: 404 });
  }
  return Response.json(study);
}

// List series for a study
export function getStudySeries(req: Request & { params: { studyUid: string } }) {
  const { studyUid } = req.params;
  const series = db
    .query(
      `
      SELECT se.*,
        (SELECT COUNT(*) FROM instances WHERE series_instance_uid = se.series_instance_uid) as instance_count
      FROM series se
      WHERE se.study_instance_uid = ?
      ORDER BY se.series_number ASC
    `
    )
    .all(studyUid);

  return Response.json(series);
}

// Get a specific series
export function getSeries(req: Request & { params: { seriesUid: string } }) {
  const { seriesUid } = req.params;
  const series = db
    .query(
      `
      SELECT se.*,
        (SELECT COUNT(*) FROM instances WHERE series_instance_uid = se.series_instance_uid) as instance_count
      FROM series se
      WHERE se.series_instance_uid = ?
    `
    )
    .all(seriesUid);

  if (!series) {
    return Response.json({ error: "Series not found" }, { status: 404 });
  }
  return Response.json(series);
}

// List instances for a series
export function getSeriesInstances(req: Request & { params: { seriesUid: string } }) {
  const { seriesUid } = req.params;
  const instances = db
    .query(
      `
      SELECT * FROM instances
      WHERE series_instance_uid = ?
      ORDER BY instance_number ASC
    `
    )
    .all(seriesUid);

  return Response.json(instances);
}

// Get a specific instance
export function getInstance(req: Request & { params: { sopUid: string } }) {
  const { sopUid } = req.params;
  const instance = db
    .query("SELECT * FROM instances WHERE sop_instance_uid = ?")
    .get(sopUid);

  if (!instance) {
    return Response.json({ error: "Instance not found" }, { status: 404 });
  }
  return Response.json(instance);
}

// Download a DICOM file
export async function getInstanceFile(req: Request & { params: { sopUid: string } }) {
  const { sopUid } = req.params;
  const instance = db
    .query("SELECT file_path FROM instances WHERE sop_instance_uid = ?")
    .get(sopUid) as any;

  if (!instance) {
    return Response.json({ error: "Instance not found" }, { status: 404 });
  }

  const file = Bun.file(instance.file_path);
  if (!(await file.exists())) {
    return Response.json(
      { error: "File not found on disk" },
      { status: 404 }
    );
  }

  return new Response(file, {
    headers: {
      "Content-Type": "application/dicom",
      "Content-Disposition": `attachment; filename="${sopUid}.dcm"`,
    },
  });
}

// Search studies by patient
export function getPatientStudies(req: Request & { params: { patientId: string } }) {
  const { patientId } = req.params;
  const studies = db
    .query(
      `
      SELECT s.*,
        (SELECT COUNT(*) FROM series WHERE study_instance_uid = s.study_instance_uid) as series_count,
        (SELECT COUNT(*) FROM instances WHERE study_instance_uid = s.study_instance_uid) as instance_count
      FROM studies s
      WHERE s.patient_id = ?
      ORDER BY s.study_date DESC
    `
    )
    .all(patientId);

  return Response.json(studies);
}

// Routes object for Bun.serve
export const routes = {
  // Health check
  "/health": healthRoute,

  // Statistics
  "/api/stats": {
    GET: getStats,
  },

  // Studies
  "/api/studies": {
    GET: getStudies,
  },
  "/api/studies/:studyUid": {
    GET: getStudy,
  },
  "/api/studies/:studyUid/series": {
    GET: getStudySeries,
  },

  // Series
  "/api/series/:seriesUid": {
    GET: getSeries,
  },
  "/api/series/:seriesUid/instances": {
    GET: getSeriesInstances,
  },

  // Instances
  "/api/instances/:sopUid": {
    GET: getInstance,
  },
  "/api/instances/:sopUid/file": {
    GET: getInstanceFile,
  },

  // Search
  "/api/search/patients/:patientId/studies": {
    GET: getPatientStudies,
  },
};
