const SUPABASE_URL = "https://glmukflogpqwmjmlrwyc.supabase.co/rest/v1/";
const SUPABASE_ANON_KEY = "sb_publishable__kBECPgBB3PZa_GLTGSDyw_3oSO1AVR";
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let activeCode = null;
let currentLogs = [];

document.getElementById("sessionForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const btn = document.getElementById("submitBtn");
    btn.innerText = "Locking GPS...";
    btn.disabled = true;

    navigator.geolocation.getCurrentPosition(async (pos) => {
        const code = String(Math.floor(100000 + Math.random() * 900000));
        const payload = {
            code: code,
            teacher_name: document.getElementById("teacherName").value.trim(),
            semester: document.getElementById("semester").value.trim(),
            course: document.getElementById("course").value.trim(),
            total_hours: parseInt(document.getElementById("totalHours").value),
            session_hours: parseFloat(document.getElementById("sessionHours").value),
            start_time: document.getElementById("startTime").value,
            end_time: document.getElementById("endTime").value,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            radius_meters: parseFloat(document.getElementById("radius").value)
        };

        const { error } = await db.from("sessions").insert([payload]);
        if (error) {
            alert("Database Error: " + error.message);
            btn.innerText = "Lock GPS & Generate Code / QR";
            btn.disabled = false;
            return;
        }

        activeCode = code;
        document.getElementById("placeholder").classList.add("hidden");
        document.getElementById("codeDisplay").classList.remove("hidden");
        document.getElementById("sixDigit").innerText = code;
        document.getElementById("sessionSummary").innerText = `${payload.course} (${payload.semester}) • ${payload.start_time} to ${payload.end_time} (${payload.session_hours} hrs)`;
        document.getElementById("gpsCoords").innerText = `GPS: ${payload.lat.toFixed(5)}, ${payload.lng.toFixed(5)} (${payload.radius_meters}m)`;

        const qrBox = document.getElementById("qrcode");
        qrBox.innerHTML = "";
        new QRCode(qrBox, { text: code, width: 150, height: 150 });

        btn.innerText = "Session Live";
        setInterval(fetchLogs, 3000);
    }, () => {
        alert("Location permission denied! Please allow GPS access.");
        btn.innerText = "Lock GPS & Generate Code / QR";
        btn.disabled = false;
    }, { enableHighAccuracy: true });
});

async function fetchLogs() {
    if (!activeCode) return;
    const { data, error } = await db.from("attendance_logs").select("*").eq("session_code", activeCode).order("created_at", { ascending: false });
    if (error || !data) return;
    currentLogs = data;
    document.getElementById("countBadge").innerText = data.length;
    if (data.length === 0) return;
    document.getElementById("logsList").innerHTML = data.map(item => `
        <div class="flex justify-between items-center p-2.5 bg-slate-900 rounded-lg border border-slate-800">
            <div><span class="font-bold text-white">${item.roll_no}</span> <span class="text-slate-300 ml-1">${item.student_name}</span></div>
            <span class="text-emerald-400 font-medium">${item.distance_m}m • +${item.hours_credited}h</span>
        </div>
    `).join("");
}

function exportCSV() {
    if (currentLogs.length === 0) return alert("No records yet.");
    const headers = "Roll No,Student Name,Session Code,Distance (m),Hours Credited,Timestamp\n";
    const rows = currentLogs.map(r => `${r.roll_no},"${r.student_name}",${r.session_code},${r.distance_m},${r.hours_credited},${r.created_at}`).join("\n");
    const blob = new Blob([headers + rows], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `attendance_${activeCode}.csv`;
    a.click();
}
