// --- CONFIGURATION ---
const SEMESTER_YEAR = 2026;
const SEMESTER_START = new Date(SEMESTER_YEAR, 0, 1);
const SEMESTER_END = new Date(SEMESTER_YEAR, 5, 30);

let currentViewDate = new Date(SEMESTER_START);
let activeCourseId;
let activeDayIndex; // <--- NEW: Stores the day index (1=Mon, 2=Tue)
let currentStudentId = null;
let hoveredEventId = null;

function init() {
    loadStudents();
    const today = new Date();
    if (today >= SEMESTER_START && today <= SEMESTER_END) currentViewDate = today;
    
    renderCalendar();
    renderMiniCalendar();
    setupKeyboardShortcuts();
}

async function loadStudents() {
    const res = await fetch('/get_students');
    const students = await res.json();
    const select = document.getElementById('student-select');
    
    select.innerHTML = '<option value="" disabled>Select Student</option>';
    students.forEach(s => {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.innerText = s.name;
        select.appendChild(opt);
    });

    if (students.length > 0) {
        currentStudentId = students[0].id;
        select.value = currentStudentId;
        loadWeekData();
    }
}

async function addNewStudent() {
    const name = prompt("Enter Student Name:");
    if (!name) return;
    await fetch('/add_student', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ name }) });
    loadStudents();
}

function changeStudent() {
    currentStudentId = document.getElementById('student-select').value;
    loadWeekData();
}

async function loadWeekData() {
    if (!currentStudentId) return;

    // Calculate Sunday of the current view
    const d = new Date(currentViewDate);
    d.setDate(d.getDate() - d.getDay());
    const dateStr = d.toISOString().split('T')[0];

    const res = await fetch(`/get_week_data?week_start=${dateStr}&student_id=${currentStudentId}`);
    const courses = await res.json();
    
    document.querySelectorAll('.event-card').forEach(e => e.remove());

    courses.forEach(c => {
        const cell = document.getElementById(`cell-${c.day}-${c.hour}`);
        if (!cell) return;
        
        // Calculate the specific date of this card (e.g., Feb 2nd)
        const startOfWeek = new Date(currentViewDate);
        startOfWeek.setDate(currentViewDate.getDate() - currentViewDate.getDay());
        const cardDate = new Date(startOfWeek);
        cardDate.setDate(cardDate.getDate() + c.day); // Sunday + day index

        if (cardDate < SEMESTER_START || cardDate > SEMESTER_END) return;

        const card = document.createElement('div');
        card.className = `event-card absolute inset-1 text-black text-[10px] p-1 rounded font-bold cursor-pointer transition-all shadow-md hover:scale-105`;
        
        if (c.status === 'completed') card.style.backgroundColor = '#5B9064';
        else if (c.status === 'skipped') card.style.backgroundColor = '#CA5B3F';
        else card.style.backgroundColor = '#9e7bb5';

        card.innerText = c.name;
        card.onmouseenter = () => { hoveredEventId = c.id; };
        card.onmouseleave = () => { hoveredEventId = null; };
        
        // --- CRITICAL FIX: Pass c.day to the modal function ---
        card.onclick = (ev) => { 
            ev.stopPropagation(); 
            openActionModal(c.id, c.name, c.day); 
        };
        
        card.oncontextmenu = (ev) => { ev.preventDefault(); deleteCourse(c.id); }
        cell.appendChild(card);
    });
    updateStats();
    updateSubjectStats();
}

async function updateEventDetails(status) {
    if (!currentStudentId) return alert("Select a student first!");
    
    const newName = document.getElementById('action-name-input').value;
    
    // 1. Get Sunday of current view
    const sunday = new Date(currentViewDate);
    sunday.setDate(sunday.getDate() - sunday.getDay());
    
    // 2. Calculate the EXACT date of the clicked class
    // activeDayIndex is stored when you click the card (0=Sun, 1=Mon... in JS logic, but check DB logic)
    // DB stores 1=Mon, 2=Tue... so Sunday + 1 = Monday. Correct.
    const targetDate = new Date(sunday);
    targetDate.setDate(sunday.getDate() + activeDayIndex); 
    
    const dateStr = targetDate.toISOString().split('T')[0];

    await fetch('/update_event_details', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ 
            student_id: currentStudentId, 
            course_id: activeCourseId, 
            week_start: dateStr, // SENDING SPECIFIC DATE (e.g., 2026-02-02)
            status: status, 
            custom_name: newName 
        })
    });
    
    closeActionModal();
    loadWeekData();
}

// ... (Rest of functions: updateStats, updateSubjectStats, renderCalendar, etc.)
// COPY PASTE THE REST OF THE UTILS FROM PREVIOUS VERSIONS BELOW
// For brevity, here are the helper functions:

async function updateStats() {
    if (!currentStudentId) return;
    const res = await fetch(`/get_stats?student_id=${currentStudentId}`);
    const data = await res.json();
    document.getElementById('total-stats').innerText = data.percent.toFixed(2) + "%";
}

async function updateSubjectStats() {
    if (!currentStudentId) return;
    const res = await fetch(`/get_subject_stats?student_id=${currentStudentId}`);
    const stats = await res.json();
    const container = document.getElementById('subject-stats-container');
    container.innerHTML = ''; 
    const subjects = Object.keys(stats).sort();
    subjects.forEach(subject => {
        const data = stats[subject];
        const row = document.createElement('div');
        row.className = "flex justify-between items-center text-sm group cursor-default";
        const percentage = data.total === 0 ? 100 : (data.attended / data.total) * 100;
        const colorClass = percentage < 75 && data.total > 0 ? "text-red-400" : "text-gray-500";
        row.innerHTML = `<span class="text-gray-300 font-medium truncate w-32" title="${subject}">${subject}</span><span class="${colorClass} font-mono text-xs bg-[#1a1a1a] px-2 py-1 rounded">${data.attended} / ${data.total}</span>`;
        container.appendChild(row);
    });
}
function renderCalendar() {
    const header = document.getElementById('day-headers');
    const body = document.getElementById('calendar-body');
    const days = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    document.getElementById('current-month').innerText = `${months[currentViewDate.getMonth()]} ${currentViewDate.getFullYear()}`;
    while(header.children.length > 1) header.removeChild(header.lastChild);
    const startOfWeek = new Date(currentViewDate);
    startOfWeek.setDate(currentViewDate.getDate() - currentViewDate.getDay());
    for(let i=0; i<7; i++) {
        const d = new Date(startOfWeek);
        d.setDate(d.getDate() + i);
        const isOutOfSemester = d < SEMESTER_START || d > SEMESTER_END;
        const div = document.createElement('div');
        div.className = `text-center py-2 border-r border-gray-800 ${isToday(d) ? 'bg-gray-800/30' : ''} ${isOutOfSemester ? 'opacity-30' : ''}`;
        div.innerHTML = `<div class="text-[10px] text-gray-500 font-bold tracking-wider">${days[i]}</div><div class="text-xl font-medium ${isToday(d) ? 'text-blue-400' : 'text-white'}">${d.getDate()}</div>`;
        header.appendChild(div);
    }
    if(body.children.length === 0) {
        for(let h=7; h<=19; h++) { 
            const timeLabel = document.createElement('div');
            timeLabel.className = 'text-[10px] text-gray-500 text-right pr-2 pt-1 border-r border-gray-800 h-16';
            let displayHour = h > 12 ? h - 12 : h;
            timeLabel.innerText = `${displayHour} ${h >= 12 ? 'PM' : 'AM'}`;
            body.appendChild(timeLabel);
            for(let d=0; d<7; d++) {
                const cell = document.createElement('div');
                cell.className = 'border-r border-b border-gray-900 h-16 relative hover:bg-gray-800/30 cursor-pointer';
                cell.id = `cell-${d}-${h}`;
                cell.onclick = () => openCreateModal(d, h);
                body.appendChild(cell);
            }
        }
    }
}
function changeWeek(dir) {
    const newDate = new Date(currentViewDate);
    newDate.setDate(newDate.getDate() + (dir * 7));
    if (newDate < SEMESTER_START || newDate > SEMESTER_END) return;
    currentViewDate = newDate;
    renderCalendar();
    loadWeekData();
    renderMiniCalendar();
}
function goToToday() {
    const today = new Date();
    if (today >= SEMESTER_START && today <= SEMESTER_END) currentViewDate = today;
    else currentViewDate = new Date(SEMESTER_START);
    renderCalendar();
    loadWeekData();
    renderMiniCalendar();
}
function renderMiniCalendar() {
    const container = document.getElementById('mini-calendar');
    if(!container) return;
    container.innerHTML = '';
    const year = currentViewDate.getFullYear();
    const month = currentViewDate.getMonth();
    const title = document.createElement('div');
    title.className = "text-sm font-bold mb-2 pl-2 text-white flex justify-between";
    title.innerHTML = `<span>${new Date(year, month).toLocaleString('default', { month: 'long' })}</span>`;
    container.appendChild(title);
    const grid = document.createElement('div');
    grid.className = "grid grid-cols-7 text-center text-xs gap-1";
    ['S','M','T','W','T','F','S'].forEach(d => grid.innerHTML += `<div class="text-gray-500">${d}</div>`);
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    for(let i=0; i<firstDay; i++) grid.innerHTML += `<div></div>`;
    for(let i=1; i<=daysInMonth; i++) {
        const d = new Date(year, month, i);
        const isOutOfSemester = d < SEMESTER_START || d > SEMESTER_END;
        const isSelected = i === currentViewDate.getDate();
        const classes = isSelected ? 'bg-blue-600 text-white' : (isOutOfSemester ? 'text-gray-600 cursor-not-allowed' : 'hover:bg-gray-800 cursor-pointer text-gray-300');
        grid.innerHTML += `<div class="p-1 rounded-full ${classes}">${i}</div>`;
    }
    container.appendChild(grid);
}
function isToday(date) { const today = new Date(); return date.getDate() === today.getDate() && date.getMonth() === today.getMonth() && date.getFullYear() === today.getFullYear(); }
function openCreateModal(d, h) { selectedDay = d; selectedHour = h; document.getElementById('event-modal').classList.remove('hidden'); document.getElementById('event-modal').classList.add('flex'); document.getElementById('modal-input').focus(); }
function closeModal() { document.getElementById('event-modal').classList.add('hidden'); document.getElementById('event-modal').classList.remove('flex'); document.getElementById('modal-input').value = ''; }

// --- UPDATED OPEN ACTION MODAL ---
function openActionModal(id, name, dayIndex) { 
    activeCourseId = id; 
    activeDayIndex = dayIndex; // STORE THE DAY INDEX
    document.getElementById('action-name-input').value = name; 
    document.getElementById('action-modal').classList.remove('hidden'); 
    document.getElementById('action-modal').classList.add('flex'); 
    document.getElementById('action-name-input').focus(); 
}
function closeActionModal() { document.getElementById('action-modal').classList.add('hidden'); document.getElementById('action-modal').classList.remove('flex'); }
function openBaselineModal() { if (!currentStudentId) return alert("Select student first"); document.getElementById('baseline-modal').classList.remove('hidden'); document.getElementById('baseline-modal').classList.add('flex'); }
function closeBaselineModal() { document.getElementById('baseline-modal').classList.add('hidden'); document.getElementById('baseline-modal').classList.remove('flex'); }

async function submitEvent() {
    const name = document.getElementById('modal-input').value;
    if (!name) return;
    await fetch('/save_course', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name, day_index: selectedDay, hour: selectedHour}) });
    closeModal();
    loadWeekData();
}
async function deleteCourse(id) { if(confirm("Delete this course?")) { await fetch(`/delete_course/${id}`, {method: 'DELETE'}); loadWeekData(); } }
async function submitBaseline() {
    const date = document.getElementById('base-date').value;
    const percent = document.getElementById('base-percent').value;
    if (!date || !percent) return alert("Fill all fields");
    await fetch('/set_baseline', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ student_id: currentStudentId, date: date, percentage: percent }) });
    closeBaselineModal();
    updateStats();
}
function setupKeyboardShortcuts() {
    document.getElementById('modal-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitEvent(); });
    document.getElementById('action-name-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') updateEventDetails('pending'); });
    document.addEventListener('keydown', (e) => {
        if (document.activeElement.tagName === 'INPUT') return;
        if ((e.key === 'Delete' || e.key === 'Backspace') && hoveredEventId !== null) deleteCourse(hoveredEventId);
    });
}
window.onload = init;