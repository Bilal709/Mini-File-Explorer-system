let currentPath = "";
let selectedItem = null;
let clipboard = { type: null, path: null }; // For copy/move

// --- ICONS AND HELPERS ---
const getIcon = (type, name) => {
    if (type === "folder") return `<i class="material-icons file-icon folder-icon">folder</i>`;
    if (name.endsWith('.txt')) return `<i class="material-icons file-icon">description</i>`;
    if (name.endsWith('.py') || name.endsWith('.js') || name.endsWith('.html')) return `<i class="material-icons file-icon">code</i>`;
    if (name.endsWith('.jpg') || name.endsWith('.png') || name.endsWith('.jpeg')) return `<i class="material-icons file-icon">image</i>`;
    if (name.endsWith('.mp4') || name.endsWith('.mkv')) return `<i class="material-icons file-icon">movie</i>`;
    return `<i class="material-icons file-icon file-icon-default">insert_drive_file</i>`;
};

const updateStatus = (message) => {
    const statusEl = document.getElementById("operation-status");
    if(statusEl) statusEl.textContent = message;
};

// ------------------- UI UPDATE -------------------
async function updateTableFromServer() {
    updateStatus("Loading directory...");
    const tbody = document.getElementById("fileTableBody");
    if (!tbody) return;
    
    tbody.innerHTML = "";

    try {
        let response = await fetch(`/list?path=${encodeURIComponent(currentPath)}`);
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        let items = await response.json();

        if (items.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color:#777;">Empty Directory</td></tr>`;
        }

        items.forEach(item => {
            const iconHtml = getIcon(item.type, item.name);
            tbody.innerHTML += `
            <tr ondblclick="openItem('${item.name}')" oncontextmenu="showContext(event,'${item.name}', '${item.type}')">
                <td class="name-col">${iconHtml} ${item.name}</td>
                <td>${item.size}</td>
                <td>${item.permissions}</td>
                <td class="modified-col">${new Date(item.modified * 1000).toLocaleString()}</td>
                <td><button class="action-button" onclick="deleteSelectedItem('${item.name}')">Delete</button></td>
            </tr>`;
        });
        updateStatus("Directory loaded successfully.");

    } catch (error) {
        console.error(error);
        updateStatus(`Error loading directory: ${error.message}. Is Flask running?`);
    }

    // Breadcrumb
    let breadcrumbHtml = `<span onclick="navigateTo(-1)">/</span>`; // Root
    let parts = currentPath.split("/").filter(p => p.length > 0);
    
    parts.forEach((folder, idx) => {
        breadcrumbHtml += ` / <span onclick="navigateTo(${idx})">${folder}</span>`;
    });
    
    const breadcrumbEl = document.getElementById("breadcrumb");
    if(breadcrumbEl) breadcrumbEl.innerHTML = breadcrumbHtml;
}

// ------------------- BREADCRUMB NAVIGATION -------------------
function navigateTo(idx) {
    let parts = currentPath.split("/").filter(p => p.length > 0);
    
    if (idx === -1) { // Navigate to root
        currentPath = "";
    } else {
        currentPath = parts.slice(0, idx + 1).join("/");
    }
    updateTableFromServer();
}

// ------------------- CREATE -------------------
async function createEntry() {
    let name = document.getElementById("fileName").value.trim();
    if (!name) return alert("Enter a name for the file or folder!");

    updateStatus(`Creating '${name}'...`);
    try {
        let response = await fetch("/create", {
            method: "POST",
            headers: {"Content-Type":"application/json"},
            body: JSON.stringify({name: name, folder: currentPath})
        });
        
        let result = await response.json();

        if (result.status === "success") {
            document.getElementById("fileName").value = "";
            updateStatus(`'${name}' created successfully.`);
            updateTableFromServer();
        } else {
            updateStatus(`Failed to create: ${result.message}`);
        }
    } catch (error) {
        updateStatus(`Error creating file: ${error.message}`);
    }
}

// ------------------- DELETE -------------------
async function deleteItem(name) {
    if (!confirm(`Are you sure you want to delete '${name}'?`)) return;
    
    updateStatus(`Deleting '${name}'...`);
    try {
        let response = await fetch("/delete", {
            method: "POST",
            headers: {"Content-Type":"application/json"},
            body: JSON.stringify({name: name, folder: currentPath})
        });
        
        let result = await response.json();
        
        if (result.status === "success") {
            updateStatus(`'${name}' deleted successfully.`);
            updateTableFromServer();
        } else {
            updateStatus(`Failed to delete: ${result.message}`);
        }
    } catch (error) {
        updateStatus(`Error deleting file: ${error.message}`);
    }
}

function deleteSelected() {
    if (selectedItem) deleteItem(selectedItem);
}

function deleteSelectedItem(name) {
    deleteItem(name);
}

// ------------------- OPEN / DOWNLOAD -------------------
function openItem(name) {
    // Check if folder by looking for extension (heuristic)
    const isFolder = !name.includes('.'); 
    
    if (isFolder) {
        currentPath = currentPath ? currentPath + "/" + name : name;
        updateTableFromServer();
    } else {
        updateStatus(`Opening: ${name}...`);
        const url = `/download?name=${encodeURIComponent(name)}&folder=${encodeURIComponent(currentPath)}`;
        window.open(url, "_self"); 
    }
}

// ------------------- CONTEXT MENU -------------------
let selectedType = null;
function showContext(event, name, type) {
    event.preventDefault();
    selectedItem = name;
    selectedType = type;

    let menu = document.getElementById("contextMenu");
    menu.style.display = "block";
    menu.style.left = event.pageX + "px";
    menu.style.top = event.pageY + "px";
}

document.addEventListener("click", () => {
    const menu = document.getElementById("contextMenu");
    if(menu) menu.style.display = "none";
});

// ------------------- RENAME -------------------
async function renameItem() {
    let newName = prompt("Enter new name for " + selectedItem + ":", selectedItem);
    if (!newName || newName.trim() === selectedItem) return;
    
    updateStatus(`Renaming '${selectedItem}' to '${newName}'...`);
    try {
        let response = await fetch("/rename", {
            method: "POST",
            headers: {"Content-Type":"application/json"},
            body: JSON.stringify({old_name: selectedItem, new_name: newName, folder: currentPath})
        });
        
        let result = await response.json();

        if (result.status === "success") {
            updateStatus(`Renamed successfully.`);
            updateTableFromServer();
        } else {
            updateStatus(`Failed to rename: ${result.message}`);
        }
    } catch (error) {
        updateStatus(`Error renaming: ${error.message}`);
    }
}

// ------------------- CHANGE PERMISSIONS -------------------
async function changePermissions() {
    if (!selectedItem) return;

    let newPerm = prompt(`Enter new permissions (e.g., 755, 644) for ${selectedItem}:`);
    if (!newPerm) return;
    
    updateStatus(`Changing permissions for '${selectedItem}'...`);
    try {
        let response = await fetch("/chmod", {
            method: "POST",
            headers: {"Content-Type":"application/json"},
            body: JSON.stringify({name: selectedItem, folder: currentPath, permissions: newPerm})
        });
        
        let result = await response.json();
        
        if (result.status === "success") {
            updateStatus(`Permissions changed successfully.`);
            updateTableFromServer();
        } else {
            updateStatus(`Failed to change permissions: ${result.message}`);
        }
    } catch (error) {
        updateStatus(`Error changing permissions: ${error.message}`);
    }
}

// ------------------- COPY / MOVE -------------------
function startMoveCopy(operation) {
    if (!selectedItem) return;
    
    clipboard.type = operation; // 'copy' or 'move'
    clipboard.path = (currentPath ? currentPath + "/" : "") + selectedItem;
    updateStatus(`Item selected for ${operation}: ${selectedItem}. Click 'Paste' to finish.`);
    selectedItem = null;
}

async function pasteItem() {
    if (!clipboard.path) return alert("Nothing to paste! Select an item first.");
    
    const operation = clipboard.type;
    const sourcePath = clipboard.path;
    const targetFolder = currentPath;
    
    // Safety: Prevent moving into own subfolder
    const sourceFileName = sourcePath.split('/').pop();
    const sourceFolderPath = sourcePath.substring(0, sourcePath.length - sourceFileName.length).replace(/\/$/, '');
    
    if (sourceFolderPath === targetFolder && operation === 'move') {
        alert("Cannot move an item into the same folder. Use Rename instead.");
        clipboard = { type: null, path: null }; 
        return;
    }

    updateStatus(`${operation.toUpperCase()} in progress...`);
    
    try {
        let response = await fetch("/threaded_operation", {
            method: "POST",
            headers: {"Content-Type":"application/json"},
            body: JSON.stringify({ 
                operation: operation,
                source_path: sourcePath,
                target_folder: targetFolder
            })
        });
        
        let result = await response.json();

        if (result.status === "started") {
            updateStatus(`Starting background ${operation} of ${sourceFileName}...`);
            pollOperationStatus(result.task_id);
        } else {
            updateStatus(`Operation failed to start: ${result.message}`);
        }
        
        clipboard = { type: null, path: null }; 
    } catch (error) {
        updateStatus(`Error pasting: ${error.message}`);
    }
}

async function pollOperationStatus(taskId) {
    const interval = setInterval(async () => {
        try {
            let response = await fetch(`/status/${taskId}`);
            let result = await response.json();

            if (result.status === 'SUCCESS') {
                clearInterval(interval);
                updateStatus(`Operation finished: ${result.result}`);
                updateTableFromServer();
            } else if (result.status === 'PENDING' || result.status === 'PROGRESS') {
                updateStatus(`Operation in progress: ${result.state}`);
            } else if (result.status === 'FAILURE') {
                clearInterval(interval);
                updateStatus(`Operation failed: ${result.state}`);
                updateTableFromServer();
            }
        } catch (error) {
            clearInterval(interval);
            updateStatus(`Error polling status: ${error.message}`);
        }
    }, 1000); 
}

// ------------------- SEARCH -------------------
function searchFiles() {
    let q = document.getElementById("searchBar").value.toLowerCase();
    document.querySelectorAll("#fileTableBody tr").forEach(row => {
        const nameCell = row.querySelector("td:first-child").textContent.toLowerCase();
        row.style.display = nameCell.includes(q) ? "" : "none";
    });
}

// ------------------- BACK -------------------
function goBack() {
    if (!currentPath) return;
    
    let parts = currentPath.split("/").filter(p => p.length > 0);
    parts.pop();
    currentPath = parts.join("/");
    updateTableFromServer();
}

// ------------------- METADATA -------------------
async function viewMetadata() {
    if (!selectedItem) return;
    
    updateStatus(`Fetching metadata for '${selectedItem}'...`);
    try {
        let response = await fetch(`/metadata?name=${encodeURIComponent(selectedItem)}&folder=${encodeURIComponent(currentPath)}`);
        let result = await response.json();

        if (result.status === "success") {
            updateStatus(`Metadata loaded.`);
            alert(`
                File: ${selectedItem}\n
                Size: ${result.metadata.size}\n
                Permissions: ${result.metadata.permissions}\n
                Last Modified: ${new Date(result.metadata.modified * 1000).toLocaleString()}\n
                Type: ${result.metadata.type}
            `);
        } else {
            updateStatus(`Failed to fetch metadata: ${result.message}`);
        }
    } catch (error) {
        updateStatus(`Error fetching metadata: ${error.message}`);
    }
}

// ------------------- INIT -------------------
window.onload = updateTableFromServer;