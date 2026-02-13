from flask import Flask, render_template, request, jsonify
from flask_sqlalchemy import SQLAlchemy
from datetime import datetime, timedelta, date
import os, json

app = Flask(__name__)
basedir = os.path.abspath(os.path.dirname(__file__))
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///' + os.path.join(basedir, 'attendance.db')
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
db = SQLAlchemy(app)

# --- CONSTANTS ---
SEMESTER_START = date(2026, 1, 1)

# --- MODELS ---
class Student(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)

class Course(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    day_index = db.Column(db.Integer, nullable=False) # 1=Mon, 7=Sun
    hour = db.Column(db.Integer, nullable=False)

class AttendanceLog(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    student_id = db.Column(db.Integer, db.ForeignKey('student.id'), nullable=False)
    course_id = db.Column(db.Integer, db.ForeignKey('course.id'), nullable=False)
    date_str = db.Column(db.String(20), nullable=False)
    status = db.Column(db.String(20), default='pending')
    custom_name = db.Column(db.String(100), nullable=True)

class Baseline(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    student_id = db.Column(db.Integer, db.ForeignKey('student.id'), nullable=False)
    date_str = db.Column(db.String(20), nullable=False)
    percentage = db.Column(db.Float, nullable=False)

# --- HELPERS ---
def get_classes_between(start_date, end_date):
    total = 0
    schedule_map = {}
    for c in Course.query.all():
        schedule_map[c.day_index] = schedule_map.get(c.day_index, 0) + 1
    
    current = start_date
    while current <= end_date:
        day_idx = current.weekday() + 1 
        total += schedule_map.get(day_idx, 0)
        current += timedelta(days=1)
    return total

# --- ROUTES ---
@app.route('/')
def index():
    return render_template('index.html')

@app.route('/get_students')
def get_students():
    return jsonify([{"id": s.id, "name": s.name} for s in Student.query.all()])

@app.route('/add_student', methods=['POST'])
def add_student():
    new_student = Student(name=request.json['name'])
    db.session.add(new_student)
    db.session.commit()
    return jsonify({"success": True, "id": new_student.id})

@app.route('/set_baseline', methods=['POST'])
def set_baseline():
    data = request.json
    existing = Baseline.query.filter_by(student_id=data['student_id'], date_str=data['date']).first()
    if existing:
        existing.percentage = float(data['percentage'])
    else:
        db.session.add(Baseline(student_id=data['student_id'], date_str=data['date'], percentage=float(data['percentage'])))
    db.session.commit()
    return jsonify({"success": True})

@app.route('/get_week_data')
def get_week_data():
    week_start_str = request.args.get('week_start')
    student_id = request.args.get('student_id')
    if not student_id: return jsonify([])

    # FIX: Search for range (Sunday to Saturday) instead of just Sunday
    start_date = datetime.strptime(week_start_str, "%Y-%m-%d").date()
    end_date = start_date + timedelta(days=6)

    courses = Course.query.all()
    
    # Get all logs that happen anytime this week
    logs = AttendanceLog.query.filter(
        AttendanceLog.student_id == student_id,
        AttendanceLog.date_str >= str(start_date),
        AttendanceLog.date_str <= str(end_date)
    ).all()
    
    log_map = {log.course_id: log for log in logs}

    output = []
    for c in courses:
        log = log_map.get(c.id)
        display_name = log.custom_name if (log and log.custom_name) else c.name
        status = log.status if log else 'pending'
        output.append({"id": c.id, "name": display_name, "day": c.day_index, "hour": c.hour, "status": status})
    return jsonify(output)

@app.route('/update_event_details', methods=['POST'])
def update_event_details():
    data = request.json
    # Find log by EXACT DATE (e.g. 2026-02-02)
    log = AttendanceLog.query.filter_by(student_id=data['student_id'], course_id=data['course_id'], date_str=data['week_start']).first()
    
    if log:
        if 'status' in data: log.status = data['status']
        if 'custom_name' in data: log.custom_name = data['custom_name']
    else:
        db.session.add(AttendanceLog(
            student_id=data['student_id'], 
            course_id=data['course_id'], 
            date_str=data['week_start'], 
            status=data.get('status', 'pending'), 
            custom_name=data.get('custom_name', None)
        ))
    db.session.commit()
    return jsonify({"success": True})

@app.route('/get_stats')
def get_stats():
    student_id = request.args.get('student_id')
    if not student_id: return jsonify({"percent": 0})
    
    baseline = Baseline.query.filter_by(student_id=student_id).order_by(Baseline.date_str.desc()).first()
    
    hist_attended = 0.0
    hist_total = 0
    cutoff_date_obj = date(2025, 12, 31)

    if baseline:
        cutoff_date_obj = datetime.strptime(baseline.date_str, "%Y-%m-%d").date()
        hist_total = get_classes_between(SEMESTER_START, cutoff_date_obj)
        hist_attended = hist_total * (baseline.percentage / 100.0)

    all_logs = AttendanceLog.query.filter_by(student_id=student_id).all()
    new_attended = 0
    new_skipped = 0
    
    for log in all_logs:
        log_date_obj = datetime.strptime(log.date_str, "%Y-%m-%d").date()
        if log_date_obj > cutoff_date_obj:
            if log.status == 'completed': new_attended += 1
            elif log.status == 'skipped': new_skipped += 1
    
    final_numerator = hist_attended + new_attended
    final_denominator = hist_total + new_attended + new_skipped
    
    if final_denominator == 0: return jsonify({"percent": 0})
    return jsonify({"percent": round((final_numerator / final_denominator) * 100, 2)})

@app.route('/get_subject_stats')
def get_subject_stats():
    student_id = request.args.get('student_id')
    if not student_id: return jsonify({})

    # 1. Load Static Course Names (ID -> Name)
    # We need this to fallback to the default name if you didn't rename the class
    courses = Course.query.all()
    course_lookup = {c.id: c.name for c in courses}
    
    # 2. Initialize Stats with ALL default courses
    # This ensures even subjects with 0 attendance appear in the list
    stats = {}
    for c in courses:
        clean_name = c.name.strip()
        if clean_name not in stats:
            stats[clean_name] = {'attended': 0, 'total': 0}

    # 3. Process the Logs (The "Effective" Schedule)
    logs = AttendanceLog.query.filter_by(student_id=student_id).all()
    
    for log in logs:
        # A. Ignore Purple/Pending classes (per your strict instruction)
        if log.status == 'pending': continue

        # B. Determine the "Real" Subject Name
        # If the log has a custom_name (you renamed it), use that.
        # Otherwise, use the default course name from the lookup.
        if log.custom_name:
            effective_name = log.custom_name.strip()
        else:
            effective_name = course_lookup.get(log.course_id)
            
        if not effective_name: continue # Skip if course was deleted

        # C. Initialize if this is a new custom name we haven't seen before
        if effective_name not in stats:
            stats[effective_name] = {'attended': 0, 'total': 0}

        # D. Update Counts
        stats[effective_name]['total'] += 1
        
        if log.status == 'completed':
            stats[effective_name]['attended'] += 1

    return jsonify(stats)

@app.route('/save_course', methods=['POST'])
def save_course():
    data = request.json
    db.session.add(Course(name=data['name'], day_index=data['day_index'], hour=data['hour']))
    db.session.commit()
    return jsonify({"success": True})

@app.route('/delete_course/<int:id>', methods=['DELETE'])
def delete_course(id):
    Course.query.filter_by(id=id).delete()
    AttendanceLog.query.filter_by(course_id=id).delete()
    db.session.commit()
    return jsonify({"success": True})

if __name__ == '__main__':
    with app.app_context():
        db.create_all()
        if not Course.query.first():
            try:
                with open('timetable.json', 'r') as f:
                    schedule = json.load(f)
                    for item in schedule:
                        db.session.add(Course(name=item['name'], day_index=item['day'], hour=item['hour']))
                    db.session.commit()
            except FileNotFoundError: pass
    app.run(debug=True, port=5000)