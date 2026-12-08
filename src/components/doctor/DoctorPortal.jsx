import { useCallback, useEffect, useMemo, useState } from "react";
import { PortalLayout } from "../../components/common/PortalLayout";
import { StatCard } from "../../components/common/StatCard";
import { StatusBadge } from "../../components/common/StatusBadge";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../services/api";
import { LAB_PRIORITY_ENUM } from "../../types";

const NAV_GROUPS = [
  {
    label: "Clinical",
    items: [
      { key: "dashboard", label: "Dashboard", icon: "dashboard" },
      { key: "appointments", label: "OPD / Appointments", icon: "calendar" },
      { key: "patients", label: "Patients", icon: "users" },
      { key: "consultation", label: "Consultation", icon: "stethoscope" },
    ],
  },
  {
    label: "Diagnostics",
    items: [
      { key: "lab-orders", label: "Lab Orders", icon: "flask" },
      { key: "prescriptions", label: "Prescriptions", icon: "prescription" },
    ],
  },
];

export function DoctorPortal({ navigate }) {
  const { user: doctorUser, logout } = useAuth();
  const [activeTab, setActiveTab] = useState("dashboard");
  const [loading, setLoading] = useState(true);

  const [appointments, setAppointments] = useState([]);
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [consultations, setConsultations] = useState([]);
  const [labTests, setLabTests] = useState([]);
  const [labOrders, setLabOrders] = useState([]);

  const [patientSearch, setPatientSearch] = useState("");
  const [toast, setToast] = useState(null);
  const showToast = (text, err = false) => {
    setToast({ text, err });
    setTimeout(() => setToast(null), 3500);
  };

  // Consultation form state
  const [selectedApptId, setSelectedApptId] = useState("");
  const [existingConsultId, setExistingConsultId] = useState(null);
  const [consultForm, setConsultForm] = useState({
    chief_complaint: "",
    examination_notes: "",
    diagnosis: "",
    follow_up_date: "",
    status: "completed",
  });
  const [meds, setMeds] = useState([
    { drug_name: "", dosage: "", frequency: "", duration_days: "" },
  ]);
  const [savingConsult, setSavingConsult] = useState(false);

  // Selected patient's previous consultations & lab reports
  const [patientHistory, setPatientHistory] = useState({
    loading: false,
    consultations: [],
    labOrders: [],
  });

  // Lab order form state
  const [labForm, setLabForm] = useState({
    patient_id: "",
    test_id: "",
    priority: "routine",
  });
  const [orderingLab, setOrderingLab] = useState(false);

  const loadDoctorData = useCallback(async () => {
    setLoading(true);
    try {
      const [appts, pts, docs, depts, cons, tests, orders] = await Promise.all([
        api.getAppointments(doctorUser?.doctor_id ? { doctorId: doctorUser.doctor_id } : {}),
        api.getPatients("", 100),
        api.getDoctors(),
        api.getDepartments(),
        api.getConsultations(doctorUser?.doctor_id ? { doctorId: doctorUser.doctor_id } : {}),
        api.getLabTests(),
        api.getLabOrders(),
      ]);
      setAppointments(appts);
      setPatients(pts);
      setDoctors(docs);
      setDepartments(depts);
      setConsultations(cons);
      setLabTests(tests);
      setLabOrders(orders);
      if (pts.length > 0 && !labForm.patient_id) {
        setLabForm((p) => ({ ...p, patient_id: pts[0].id }));
      }
      if (tests.length > 0 && !labForm.test_id) {
        setLabForm((p) => ({ ...p, test_id: tests[0].id }));
      }
    } finally {
      setLoading(false);
    }
  }, [doctorUser?.doctor_id]);

  useEffect(() => {
    loadDoctorData();
  }, [loadDoctorData]);

  const patientMap = useMemo(
    () => new Map(patients.map((p) => [String(p.id), p])),
    [patients]
  );
  const deptMap = useMemo(
    () => new Map(departments.map((d) => [String(d.id), d])),
    [departments]
  );

  // Filter queue strictly for the signed-in doctor
  const myAppointments = useMemo(() => {
    if (!doctorUser?.doctor_id) return [];
    return appointments.filter(
      (a) => String(a.doctor_id) === String(doctorUser.doctor_id)
    );
  }, [appointments, doctorUser?.doctor_id]);

  const activeQueue = myAppointments.filter(
    (a) => a.status !== "cancelled" && a.status !== "no_show"
  );

  const filteredPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter(
      (p) =>
        p.full_name?.toLowerCase().includes(q) ||
        p.uhid?.toLowerCase().includes(q) ||
        p.phone?.includes(q)
    );
  }, [patients, patientSearch]);

  const allPrescriptions = useMemo(() => {
    const rows = [];
    for (const c of consultations) {
      const items = c.prescriptions || c.prescription_items || [];
      for (const item of items) {
        rows.push({ ...item, patient_id: c.patient_id, created_at: c.created_at });
      }
    }
    return rows;
  }, [consultations]);

  async function loadPatientMedicalHistory(patientId) {
    if (!patientId) {
      setPatientHistory({ loading: false, consultations: [], labOrders: [] });
      return;
    }
    setPatientHistory((prev) => ({ ...prev, loading: true }));
    try {
      const [cons, labs] = await Promise.all([
        api.getConsultations({ patientId }),
        api.getLabOrders({ patientId }),
      ]);
      setPatientHistory({
        loading: false,
        consultations: cons || [],
        labOrders: labs || [],
      });
    } catch {
      setPatientHistory({ loading: false, consultations: [], labOrders: [] });
    }
  }

  async function handleDownloadLabReport(orderId) {
    try {
      const res = await api.getLabReportDownloadUrl(orderId);
      if (res?.signedUrl) {
        window.open(res.signedUrl, "_blank", "noopener,noreferrer");
      } else {
        showToast("Lab report PDF is not uploaded yet.", true);
      }
    } catch (err) {
      showToast(err.message || "Could not open lab report.", true);
    }
  }

  // Strict 1:1 Consultation check: GET /api/clinical/appointment/:appointmentId first
  async function openConsultationForAppointment(appt) {
    setSelectedApptId(appt.id);
    setActiveTab("consultation");
    setExistingConsultId(null);
    setConsultForm({
      chief_complaint: appt.notes || "",
      examination_notes: "",
      diagnosis: "",
      follow_up_date: "",
      status: "completed",
    });
    setMeds([{ drug_name: "", dosage: "", frequency: "", duration_days: "" }]);

    loadPatientMedicalHistory(appt.patient_id);

    try {
      const existing = await api.getConsultationByAppointment(appt.id);
      if (existing) {
        setExistingConsultId(existing.id);
        setConsultForm({
          chief_complaint: existing.chief_complaint || "",
          examination_notes: existing.examination_notes || "",
          diagnosis: existing.diagnosis || "",
          follow_up_date: existing.follow_up_date || "",
          status: existing.status || "completed",
        });
      }
    } catch {
      /* treat as new */
    }
  }

  async function handleSaveConsultation(e) {
    e.preventDefault();
    const appt = appointments.find((a) => String(a.id) === String(selectedApptId));
    if (!appt) return showToast("Select an appointment first.", true);

    const doctorId = doctorUser?.doctor_id || doctors[0]?.id;
    if (!doctorId) return showToast("Missing doctor ID.", true);

    const validMeds = meds
      .filter((m) => m.drug_name.trim())
      .map((m) => ({
        drug_name: m.drug_name.trim(),
        dosage: m.dosage.trim() || undefined,
        frequency: m.frequency.trim() || undefined,
        duration_days: m.duration_days ? Number(m.duration_days) : undefined,
      }));

    try {
      setSavingConsult(true);
      let saved;
      if (existingConsultId) {
        saved = await api.updateConsultation(existingConsultId, consultForm);
        if (validMeds.length > 0) {
          await api.addPrescriptions(existingConsultId, validMeds);
        }
        showToast("Consultation updated.");
      } else {
        saved = await api.createConsultation({
          patient_id: appt.patient_id,
          appointment_id: appt.id,
          doctor_id: doctorId,
          ...consultForm,
          prescriptions: validMeds.length > 0 ? validMeds : undefined,
        });
        setExistingConsultId(saved.id);
        await api.updateAppointmentStatus(appt.id, "completed");
        showToast("Consultation & prescription saved!");
      }
      loadDoctorData();
    } catch (err) {
      showToast(err.message || "Failed to save consultation.", true);
    } finally {
      setSavingConsult(false);
    }
  }

  async function handleOrderLab(e) {
    e.preventDefault();
    const doctorId = doctorUser?.doctor_id || doctors[0]?.id;
    const testObj = labTests.find((t) => String(t.id) === String(labForm.test_id));
    if (!labForm.patient_id || !labForm.test_id || !doctorId) {
      return showToast("Select patient and lab test.", true);
    }

    try {
      setOrderingLab(true);
      const created = await api.createLabOrder({
        patient_id: labForm.patient_id,
        ordered_by: doctorId,
        priority: labForm.priority,
        items: [{ test_id: labForm.test_id, test_name: testObj?.test_name }],
      });
      setLabOrders((prev) => [created, ...prev]);
      showToast("Lab order submitted to LIMS.");
    } catch (err) {
      showToast(err.message || "Failed to submit lab order.", true);
    } finally {
      setOrderingLab(false);
    }
  }

  async function handleStatusChange(apptId, status) {
    try {
      await api.updateAppointmentStatus(apptId, status);
      setAppointments((prev) =>
        prev.map((a) => (String(a.id) === String(apptId) ? { ...a, status } : a))
      );
      showToast(`Status updated to ${status.replace("_", " ")}`);
    } catch (err) {
      showToast(err.message || "Failed to update status.", true);
    }
  }

  return (
    <PortalLayout
      portalName="Doctor Portal"
      roleLabel="Doctor"
      navGroups={NAV_GROUPS}
      activeKey={activeTab}
      onSelectNav={setActiveTab}
      user={doctorUser}
      onLogout={() => {
        logout();
        navigate("/staff-login");
      }}
      title="Doctor Clinical Workspace"
      subtitle={`${doctorUser?.full_name || "Doctor"} · ${doctorUser?.specialization || "OPD"}`}
    >
      {loading ? (
        <div className="panel-card empty-state">Loading clinical workspace...</div>
      ) : (
        <>
          {activeTab === "dashboard" && (
            <>
              <div className="kpi-grid">
                <StatCard
                  label="My OPD Queue"
                  value={activeQueue.length}
                  note="Active & scheduled patients"
                  icon="calendar"
                  tone="blue"
                />
                <StatCard
                  label="Consultations"
                  value={consultations.length}
                  note="Completed EMR records"
                  icon="stethoscope"
                  tone="teal"
                />
                <StatCard
                  label="Lab Orders"
                  value={labOrders.length}
                  note={`${labOrders.filter((l) => l.status === "pending").length} pending`}
                  icon="flask"
                  tone="amber"
                />
                <StatCard
                  label="Registered Patients"
                  value={patients.length}
                  note="Active hospital directory"
                  icon="users"
                  tone="purple"
                />
              </div>

              <div className="grid-3-1">
                <section className="panel-card">
                  <div className="panel-header">
                    <div>
                      <h2>My Queue Today</h2>
                      <p className="panel-sub">Click Consult to open EMR &amp; Prescription</p>
                    </div>
                  </div>
                  {activeQueue.length === 0 ? (
                    <div className="empty-state">No appointments in your queue.</div>
                  ) : (
                    <div className="table-wrapper">
                      <table className="hims-table">
                        <thead>
                          <tr>
                            <th>Token</th>
                            <th>Patient</th>
                            <th>Date / Slot</th>
                            <th>Status</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeQueue.slice(0, 8).map((a) => {
                            const pt = patientMap.get(String(a.patient_id));
                            return (
                              <tr key={a.id}>
                                <td><span className="token-pill">#{a.token_number || "—"}</span></td>
                                <td>
                                  <strong>{pt?.full_name || "Patient"}</strong>
                                  <div className="sub-detail">{pt?.uhid || a.patient_id}</div>
                                </td>
                                <td>
                                  {a.date} <span className="sub-detail">{a.slot}</span>
                                </td>
                                <td><StatusBadge status={a.status} /></td>
                                <td>
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-primary"
                                    onClick={() => openConsultationForAppointment(a)}
                                  >
                                    Consult
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className="panel-card">
                  <div className="panel-header">
                    <div>
                      <h2>Doctor Availability</h2>
                      <p className="panel-sub">Live OPD roster</p>
                    </div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {doctors.map((d) => (
                      <div key={d.id} className="doc-row">
                        <div>
                          <strong>{d.full_name}</strong>
                          <div className="sub-detail">{deptMap.get(String(d.department_id))?.name || d.specialization}</div>
                        </div>
                        <StatusBadge
                          status={d.is_available ? "available" : "no_show"}
                          label={d.is_available ? "Available" : "Off"}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </>
          )}

          {activeTab === "appointments" && (
            <section className="panel-card">
              <div className="panel-header">
                <div>
                  <h2>OPD Appointments</h2>
                  <p className="panel-sub">Manage patient check-in, in-progress, and consultation</p>
                </div>
              </div>
              <div className="table-wrapper">
                <table className="hims-table">
                  <thead>
                    <tr>
                      <th>Token</th>
                      <th>Patient</th>
                      <th>Date / Slot</th>
                      <th>Notes</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {myAppointments.map((a) => {
                      const pt = patientMap.get(String(a.patient_id));
                      return (
                        <tr key={a.id}>
                          <td><span className="token-pill">#{a.token_number || "—"}</span></td>
                          <td>
                            <strong>{pt?.full_name || "Patient"}</strong>
                            <div className="sub-detail">{pt?.uhid}</div>
                          </td>
                          <td>{a.date} · {a.slot}</td>
                          <td>{a.notes || "—"}</td>
                          <td><StatusBadge status={a.status} /></td>
                          <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="btn btn-xs btn-primary"
                              onClick={() => openConsultationForAppointment(a)}
                            >
                              Consult
                            </button>
                            {a.status === "checked_in" && (
                              <button
                                type="button"
                                className="btn btn-xs btn-outline"
                                onClick={() => handleStatusChange(a.id, "in_progress")}
                              >
                                Start
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeTab === "patients" && (
            <section className="panel-card">
              <div className="panel-header">
                <div>
                  <h2>Patients Directory</h2>
                  <p className="panel-sub">Search patients by name, UHID, or phone</p>
                </div>
                <input
                  className="search-input"
                  placeholder="Search patient..."
                  value={patientSearch}
                  onChange={(e) => setPatientSearch(e.target.value)}
                />
              </div>
              <div className="table-wrapper">
                <table className="hims-table">
                  <thead>
                    <tr>
                      <th>UHID</th>
                      <th>Name</th>
                      <th>Age / Gender</th>
                      <th>Blood Group</th>
                      <th>Phone</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPatients.map((p) => (
                      <tr key={p.id}>
                        <td><span className="uhid-badge">{p.uhid}</span></td>
                        <td><strong>{p.full_name}</strong></td>
                        <td style={{ textTransform: "capitalize" }}>{p.age} yrs · {p.gender}</td>
                        <td>{p.blood_group ? <span className="blood-badge">{p.blood_group}</span> : "—"}</td>
                        <td>{p.phone}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeTab === "consultation" && (
            <div className="grid-3-1">
              <section className="panel-card">
                <div className="panel-header">
                  <div>
                    <h2>EMR Consultation &amp; Prescription</h2>
                    <p className="panel-sub">
                      {existingConsultId
                        ? "Editing existing consultation (1:1 appointment link)"
                        : "Create new clinical consultation"}
                    </p>
                  </div>
                  <select
                    className="search-input"
                    value={selectedApptId}
                    onChange={(e) => {
                      const found = appointments.find((a) => String(a.id) === e.target.value);
                      if (found) openConsultationForAppointment(found);
                    }}
                  >
                    <option value="">Select Appointment...</option>
                    {activeQueue.map((a) => {
                      const pt = patientMap.get(String(a.patient_id));
                      return (
                        <option key={a.id} value={a.id}>
                          #{a.token_number || "T"} · {pt?.full_name || "Patient"} ({a.date})
                        </option>
                      );
                    })}
                  </select>
                </div>

                <form onSubmit={handleSaveConsultation} className="form-grid">
                <div className="field-group full-span">
                  <label className="field-label">Chief Complaint</label>
                  <input
                    value={consultForm.chief_complaint}
                    onChange={(e) =>
                      setConsultForm({ ...consultForm, chief_complaint: e.target.value })
                    }
                    placeholder="e.g. Fever and cough for 3 days"
                  />
                </div>
                <div className="field-group full-span">
                  <label className="field-label">Examination Notes</label>
                  <textarea
                    rows={3}
                    value={consultForm.examination_notes}
                    onChange={(e) =>
                      setConsultForm({ ...consultForm, examination_notes: e.target.value })
                    }
                    placeholder="Vitals, clinical findings, observations..."
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">Diagnosis</label>
                  <input
                    value={consultForm.diagnosis}
                    onChange={(e) => setConsultForm({ ...consultForm, diagnosis: e.target.value })}
                    placeholder="e.g. Viral URI"
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">Follow-up Date</label>
                  <input
                    type="date"
                    value={consultForm.follow_up_date}
                    onChange={(e) =>
                      setConsultForm({ ...consultForm, follow_up_date: e.target.value })
                    }
                  />
                </div>

                <div className="field-group full-span">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <label className="field-label">Prescription Items</label>
                    <button
                      type="button"
                      className="btn btn-xs btn-outline"
                      onClick={() =>
                        setMeds([
                          ...meds,
                          { drug_name: "", dosage: "", frequency: "", duration_days: "" },
                        ])
                      }
                    >
                      + Add Medicine
                    </button>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 6 }}>
                    {meds.map((m, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "2fr 1fr 1fr 1fr auto",
                          gap: 8,
                        }}
                      >
                        <input
                          placeholder="Drug name"
                          value={m.drug_name}
                          onChange={(e) => {
                            const next = [...meds];
                            next[idx].drug_name = e.target.value;
                            setMeds(next);
                          }}
                        />
                        <input
                          placeholder="Dosage (500mg)"
                          value={m.dosage}
                          onChange={(e) => {
                            const next = [...meds];
                            next[idx].dosage = e.target.value;
                            setMeds(next);
                          }}
                        />
                        <input
                          placeholder="Freq (1-0-1)"
                          value={m.frequency}
                          onChange={(e) => {
                            const next = [...meds];
                            next[idx].frequency = e.target.value;
                            setMeds(next);
                          }}
                        />
                        <input
                          type="number"
                          min="1"
                          placeholder="Days"
                          value={m.duration_days}
                          onChange={(e) => {
                            const next = [...meds];
                            next[idx].duration_days = e.target.value;
                            setMeds(next);
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-xs btn-danger-outline"
                          onClick={() => setMeds(meds.filter((_, i) => i !== idx))}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="field-group full-span" style={{ flexDirection: "row", justifyContent: "flex-end" }}>
                  <button type="submit" className="btn btn-primary" disabled={savingConsult}>
                    {savingConsult ? "Saving..." : "Save Consultation & Prescription"}
                  </button>
                </div>
              </form>
            </section>

            {/* Previous Consultations & Lab Reports for Selected Patient */}
            <aside className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div className="panel-header" style={{ marginBottom: 4 }}>
                <div>
                  <h2>Previous Medical History</h2>
                  <p className="panel-sub">Past consultations &amp; lab reports for this patient</p>
                </div>
              </div>

              {!selectedApptId ? (
                <div className="empty-state">Select an appointment to view patient history.</div>
              ) : patientHistory.loading ? (
                <div className="empty-state">Loading previous records...</div>
              ) : (
                <>
                  <div>
                    <h3 style={{ margin: "0 0 8px", fontSize: 13.5 }}>
                      Past Consultations ({patientHistory.consultations.length})
                    </h3>
                    {patientHistory.consultations.length === 0 ? (
                      <p className="sub-detail">No previous consultations found.</p>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {patientHistory.consultations.map((c) => {
                          const docName =
                            doctors.find((d) => String(d.id) === String(c.doctor_id))?.full_name ||
                            "Doctor";
                          const rxList = c.prescriptions || c.prescription_items || [];
                          return (
                            <div
                              key={c.id}
                              style={{
                                padding: 10,
                                borderRadius: "var(--radius-md)",
                                border: "1px solid var(--border)",
                                background: "var(--bg-subtle)",
                                fontSize: 12.5,
                              }}
                            >
                              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                                <strong>{c.diagnosis || c.chief_complaint || "OPD Consultation"}</strong>
                                <StatusBadge status={c.status || "completed"} />
                              </div>
                              <div className="sub-detail">
                                {new Date(c.created_at).toLocaleDateString()} · {docName}
                              </div>
                              {c.examination_notes && (
                                <div style={{ marginTop: 4, color: "var(--txt-muted)" }}>
                                  {c.examination_notes}
                                </div>
                              )}
                              {rxList.length > 0 && (
                                <div style={{ marginTop: 6, fontSize: 12 }}>
                                  <strong>Rx:</strong>{" "}
                                  {rxList.map((r) => r.drug_name).join(", ")}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 style={{ margin: "0 0 8px", fontSize: 13.5 }}>
                      Lab Reports ({patientHistory.labOrders.length})
                    </h3>
                    {patientHistory.labOrders.length === 0 ? (
                      <p className="sub-detail">No previous lab orders found.</p>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {patientHistory.labOrders.map((o) => (
                          <div key={o.id} className="doc-row">
                            <div>
                              <strong>Order #{String(o.id).slice(0, 8)}</strong>
                              <div className="sub-detail">
                                {new Date(o.created_at).toLocaleDateString()} · {o.priority}
                              </div>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <StatusBadge status={o.status || "pending"} />
                              {(o.status === "delivered" || o.report_path) && (
                                <button
                                  type="button"
                                  className="btn btn-xs btn-primary"
                                  onClick={() => handleDownloadLabReport(o.id)}
                                >
                                  PDF
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </aside>
            </div>
          )}

          {activeTab === "lab-orders" && (
            <div className="grid-3-1">
              <section className="panel-card">
                <div className="panel-header">
                  <div>
                    <h2>Laboratory Orders</h2>
                    <p className="panel-sub">LIMS diagnostic orders</p>
                  </div>
                </div>
                <div className="table-wrapper">
                  <table className="hims-table">
                    <thead>
                      <tr>
                        <th>Order ID</th>
                        <th>Patient</th>
                        <th>Priority</th>
                        <th>Status</th>
                        <th>Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {labOrders.map((o) => (
                        <tr key={o.id}>
                          <td><span className="uhid-badge">{String(o.id).slice(0, 8)}</span></td>
                          <td>{patientMap.get(String(o.patient_id))?.full_name || "Patient"}</td>
                          <td><StatusBadge status={o.priority || "routine"} /></td>
                          <td><StatusBadge status={o.status || "pending"} /></td>
                          <td>{new Date(o.created_at).toLocaleDateString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="panel-card">
                <div className="panel-header">
                  <div>
                    <h2>Order New Lab Test</h2>
                    <p className="panel-sub">Submit directly to LIMS</p>
                  </div>
                </div>
                <form onSubmit={handleOrderLab} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div className="field-group">
                    <label className="field-label">Patient</label>
                    <select
                      value={labForm.patient_id}
                      onChange={(e) => setLabForm({ ...labForm, patient_id: e.target.value })}
                    >
                      {patients.map((p) => (
                        <option key={p.id} value={p.id}>{p.full_name} ({p.uhid})</option>
                      ))}
                    </select>
                  </div>
                  <div className="field-group">
                    <label className="field-label">Lab Test</label>
                    <select
                      value={labForm.test_id}
                      onChange={(e) => setLabForm({ ...labForm, test_id: e.target.value })}
                    >
                      {labTests.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.test_name} ({t.test_code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field-group">
                    <label className="field-label">Priority</label>
                    <select
                      value={labForm.priority}
                      onChange={(e) => setLabForm({ ...labForm, priority: e.target.value })}
                    >
                      {LAB_PRIORITY_ENUM.map((p) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </div>
                  <button type="submit" className="btn btn-primary" disabled={orderingLab}>
                    {orderingLab ? "Submitting..." : "Submit Lab Order"}
                  </button>
                </form>
              </section>
            </div>
          )}

          {activeTab === "prescriptions" && (
            <section className="panel-card">
              <div className="panel-header">
                <div>
                  <h2>Issued Prescriptions</h2>
                  <p className="panel-sub">Medications prescribed across consultations</p>
                </div>
              </div>
              {allPrescriptions.length === 0 ? (
                <div className="empty-state">No prescriptions issued yet.</div>
              ) : (
                <div className="table-wrapper">
                  <table className="hims-table">
                    <thead>
                      <tr>
                        <th>Patient</th>
                        <th>Drug</th>
                        <th>Dosage</th>
                        <th>Frequency</th>
                        <th>Duration</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allPrescriptions.map((p, idx) => (
                        <tr key={p.id || idx}>
                          <td>{patientMap.get(String(p.patient_id))?.full_name || "Patient"}</td>
                          <td><strong>{p.drug_name}</strong></td>
                          <td>{p.dosage || "—"}</td>
                          <td>{p.frequency || "—"}</td>
                          <td>{p.duration_days ? `${p.duration_days} days` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {toast && (
        <div className={`toast-notification ${toast.err ? "is-err" : ""}`}>{toast.text}</div>
      )}
    </PortalLayout>
  );
}
