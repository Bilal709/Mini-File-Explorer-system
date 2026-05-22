from flask import Flask, request, jsonify, send_from_directory
import os
import shutil
import stat
import time
from flask_cors import CORS
from threading import Thread
import uuid

app = Flask(__name__)
CORS(app)

# IMPORTANT: Change this to your desired project base directory
BASE_DIR = os.path.normpath(r"C:\Users\mb917\OneDrive\Desktop\OS project")
os.makedirs(BASE_DIR, exist_ok=True)

# Global dictionary for task status
TASK_STATUS = {} 

# --- Serve frontend ---
@app.route('/')
def index():
    return send_from_directory('.', 'index.html')

@app.route('/<path:filename>')
def static_files(filename):
    return send_from_directory('.', filename)

# --- Helper function for file metadata ---
def get_file_metadata(full_path):
    st = os.stat(full_path)
    perm = oct(st.st_mode)[-3:] 
    
    is_file = os.path.isfile(full_path)
    item_type = "file" if is_file else "folder"
    
    size = os.path.getsize(full_path) if is_file else "---"
    
    return {
        "name": os.path.basename(full_path),
        "type": item_type,
        "size": size,
        "modified": os.path.getmtime(full_path),
        "permissions": perm
    }

def get_full_path(folder_path, name=None):
    """Safely constructs the full path, ensuring it is within BASE_DIR."""
    path = os.path.join(BASE_DIR, folder_path, name) if name else os.path.join(BASE_DIR, folder_path)
    path = os.path.normpath(path)
    
    if not path.startswith(BASE_DIR):
        raise Exception("Path traversal attempt detected.")
    
    return path

# --- File Operations Routes ---

@app.route("/list", methods=["GET"])
def list_files():
    try:
        folder = request.args.get("path", "")
        full_path = get_full_path(folder)
        items = []

        if not os.path.exists(full_path):
            return jsonify(items) 

        for name in os.listdir(full_path):
            item_path = os.path.join(full_path, name)
            items.append(get_file_metadata(item_path))
        
        return jsonify(items)
            
    except Exception as e:
        return jsonify({"status": "fail", "message": f"Server Error: {str(e)}"}), 500

@app.route("/create", methods=["POST"])
def create():
    data = request.json
    name = data["name"]
    folder = data.get("folder", "")
    
    try:
        path = get_full_path(folder, name)
        
        if "." in name and not os.path.isdir(path): 
            open(path, "w").close() 
        else: 
            os.makedirs(path, exist_ok=True)
            
        return jsonify({"status": "success"})
    except Exception as e:
        return jsonify({"status": "fail", "message": str(e)})

@app.route("/delete", methods=["POST"])
def delete():
    data = request.json
    folder = data.get("folder", "")
    name = data["name"]
    
    try:
        path = get_full_path(folder, name)
        
        if os.path.isfile(path):
            os.remove(path)
        elif os.path.isdir(path):
            shutil.rmtree(path)
        else:
            raise FileNotFoundError(f"File or directory not found: {name}")
            
        return jsonify({"status": "success"})
    except Exception as e:
        return jsonify({"status":"fail","message":str(e)})

@app.route("/rename", methods=["POST"])
def rename():
    data = request.json
    folder = data.get("folder", "")
    old_name = data["old_name"]
    new_name = data["new_name"]
    
    try:
        old_path = get_full_path(folder, old_name)
        new_path = get_full_path(folder, new_name)
        
        os.rename(old_path, new_path)
        return jsonify({"status": "success"})
    except Exception as e:
        return jsonify({"status":"fail","message":str(e)})

@app.route("/chmod", methods=["POST"])
def chmod_file():
    data = request.json
    folder = data.get("folder", "")
    name = data["name"]
    perm_str = data["permissions"]
    
    try:
        path = get_full_path(folder, name)
        
        perm_int = int(perm_str, 8) 
        os.chmod(path, perm_int)
        
        return jsonify({"status":"success"})
    except Exception as e:
        return jsonify({"status":"fail","message":str(e)})

@app.route("/metadata", methods=["GET"])
def get_metadata():
    name = request.args.get("name")
    folder = request.args.get("folder", "")
    
    try:
        path = get_full_path(folder, name)
        if not os.path.exists(path):
             raise FileNotFoundError(f"File or directory not found: {name}")
             
        metadata = get_file_metadata(path)
        return jsonify({"status":"success", "metadata": metadata})
    except Exception as e:
        return jsonify({"status":"fail", "message":str(e)})

@app.route("/download", methods=["GET"])
def download_file():
    name = request.args.get("name")
    folder = request.args.get("folder", "")
    
    try:
        full_path = get_full_path(folder, name)
        
        if not os.path.exists(full_path) or os.path.isdir(full_path):
            return jsonify({"status": "fail", "message": "File not found or is a directory"}), 404

        return send_from_directory(
            os.path.dirname(full_path),
            os.path.basename(full_path),
            as_attachment=False
        )
    except Exception as e:
        return jsonify({"status": "fail", "message": f"Server Error during file request: {str(e)}"}), 500

# --- Threaded Operations ---

def copy_move_task(task_id, operation, source_path_rel, target_folder_rel):
    try:
        source_path = get_full_path(source_path_rel)
        target_folder = get_full_path(target_folder_rel)
        
        if not os.path.exists(source_path):
            TASK_STATUS[task_id] = {'status': 'FAILURE', 'state': 'Source not found.'}
            return
            
        target_name = os.path.basename(source_path)
        target_path = os.path.join(target_folder, target_name)
        
        if target_path == source_path:
             TASK_STATUS[task_id] = {'status': 'FAILURE', 'state': 'Source and destination are the same.'}
             return
        
        TASK_STATUS[task_id] = {'status': 'PROGRESS', 'state': f'{operation.capitalize()}ing {target_name}...'}
        time.sleep(1)

        if operation == 'copy':
            if os.path.isdir(source_path):
                shutil.copytree(source_path, target_path)
            else:
                shutil.copy2(source_path, target_path)
            result_msg = f"Successfully copied '{target_name}'."
            
        elif operation == 'move':
            shutil.move(source_path, target_path)
            result_msg = f"Successfully moved '{target_name}'."
        
        TASK_STATUS[task_id] = {'status': 'SUCCESS', 'result': result_msg}

    except Exception as e:
        TASK_STATUS[task_id] = {'status': 'FAILURE', 'state': f'Operation failed: {str(e)}'}

@app.route("/threaded_operation", methods=["POST"])
def threaded_operation():
    data = request.json
    operation = data.get("operation")
    source_path_rel = data.get("source_path")
    target_folder_rel = data.get("target_folder")
    
    if operation not in ['copy', 'move'] or not source_path_rel or not target_folder_rel:
        return jsonify({"status": "fail", "message": "Invalid operation parameters."}), 400

    task_id = str(uuid.uuid4())
    TASK_STATUS[task_id] = {'status': 'PENDING', 'state': 'Task queued.'}
    
    thread = Thread(target=copy_move_task, args=(task_id, operation, source_path_rel, target_folder_rel))
    thread.start()
    
    return jsonify({"status": "started", "task_id": task_id})

@app.route("/status/<task_id>", methods=["GET"])
def get_task_status(task_id):
    return jsonify(TASK_STATUS.get(task_id, {'status': 'UNKNOWN', 'state': 'Task ID not found.'}))

if __name__ == "__main__":
    app.run(debug=True, port=5000)