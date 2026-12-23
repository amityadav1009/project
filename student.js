const SUPABASE_URL = "https://glmukflogpqwmjmlrwyc.supabase.co/rest/v1/";
const SUPABASE_ANON_KEY = "sb_publishable__kBECPgBB3PZa_GLTGSDyw_3oSO1AVR";
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const MODEL_URL = "https://github.io";
let modelsLoaded = false;

window.addEventListener("DOMContentLoaded", async () => {
    try {
        const video = document.getElementById("video");
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
        video.srcObject = stream;
        await Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
            faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
            faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
        ]);
        modelsLoaded = true;
        const badge = document.getElementById("modelStatus");
        badge.innerText = "FaceID Ready";
        badge.className = "text-xs px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300";
    } catch (err) {
        showStatus("Camera Error: Allow Camera access in browser settings.", true);
    }
});

function switchTab(mode) {
    document.getElementById("markForm").classList.toggle("hidden", mode !== "mark");
    document.getElementById("regForm").classList.toggle("hidden", mode !== "register");
    document.getElementById("tabMark").className = mode === "mark" ? "py-2 rounded-lg text-xs font-bold bg-emerald-600 text-white" : "py-2 rounded-lg text-xs font-bold text-slate-400";
    document.getElementById("tabReg").className = mode === "register" ? "py-2 rounded-lg text-xs font-bold bg-indigo-600 text-white" : "py-2 rounded-lg text-xs font-bold text-slate-400";
    document.getElementById("statusBox").classList.add("hidden");
}

function showStatus(msg, isError = false) {
    const box = document.getElementById("statusBox");
    box.innerText = msg;
    box.className = `mt-4 p-3.5 rounded-xl text-xs block ${isError ? "bg-red-500/20 text-red-300 border border-red-500/40" : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"}`;
}

function haversineDistance(lat1, lon1, lat2, lon2) {
    const R = 6371000, toRad = deg => deg * Math.PI / 180;
    const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function euclideanDistance(v1, v2) {
    return Math.sqrt(v1.reduce((sum, val, i) => sum + (val - v2[i]) ** 2, 0));
}

async function getFaceDescriptor() {
    if (!modelsLoaded) throw new Error("AI still loading, wait 3 seconds...");
    const detection = await faceapi.detectSingleFace(document.getElementById("video"), new faceapi.TinyFaceDetectorOptions()).withFaceLandmarks().withFaceDescriptor();
    if (!detection) throw new Error("No face detected! Look straight at the camera.");
    return Array.from(detection.descriptor);
}

document.getElementById("regForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        showStatus("Scanning facial landmarks...");
        const descriptor = await getFaceDescriptor();
        const rollNo = document.getElementById("regRoll").value.trim().toUpperCase();
        const name = document.getElementById("regName").value.trim();
        const semester = document.getElementById("regSem").value.trim();

        const { error } = await db.from("students").insert([{ roll_no: rollNo, name: name, semester: semester, face_descriptor: descriptor }]);
        if (error) {
            if (error.code === "23505") throw new Error("Roll Number already registered!");
            throw new Error(error.message);
        }
        showStatus(`Success! FaceID registered for ${name} (${rollNo}). Switch to 'Mark Attendance'.`);
    } catch (err) { showStatus(err.message, true); }
});

document.getElementById("markForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        const rollNo = document.getElementById("markRoll").value.trim().toUpperCase();
        const code = document.getElementById("sessionCode").value.trim();

        showStatus("Verifying code & student...");
        const [sessionRes, studentRes] = await Promise.all([
            db.from("sessions").select("*").eq("code", code).single(),
            db.from("students").select("*").eq("roll_no", rollNo).single()
        ]);

        if (sessionRes.error || !sessionRes.data) throw new Error("Invalid 6-digit session code.");
        if (studentRes.error || !studentRes.data) throw new Error("Roll number not found. Register FaceID first.");

        showStatus("Scanning live FaceID...");
        const liveDescriptor = await getFaceDescriptor();
        if (euclideanDistance(studentRes.data.face_descriptor, liveDescriptor) > 0.52) throw new Error("FaceID mismatch! Rejected.");

        showStatus("Checking GPS geofence...");
        navigator.geolocation.getCurrentPosition(async (pos) => {
            const dist = haversineDistance(sessionRes.data.lat, sessionRes.data.lng, pos.coords.latitude, pos.coords.longitude);
            if (dist > sessionRes.data.radius_meters) {
                return showStatus(`Geofence breach: ${Math.round(dist)}m away (Max: ${sessionRes.data.radius_meters}m).`, true);
            }
            const { error: logErr } = await db.from("attendance_logs").insert([{
                session_code: code,
                roll_no: rollNo,
                student_name: studentRes.data.name,
                distance_m: Math.round(dist * 10) / 10,
                hours_credited: sessionRes.data.session_hours
            }]);
            if (logErr) {
                if (logErr.code === "23505") return showStatus("Attendance already recorded for this session!");
                return showStatus(logErr.message, true);
            }
            showStatus(`Verified! ${studentRes.data.name} marked present (${sessionRes.data.session_hours} hrs credited at ${Math.round(dist)}m).`);
        }, () => showStatus("GPS permission denied!", true), { enableHighAccuracy: true });
    } catch (err) { showStatus(err.message, true); }
});
