import { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import AuthScreen from "./components/AuthScreen.jsx";
import { apiRequest, downloadFile as requestDownload } from "./services/api.js";

const navItems = [
	["Overview", "◫"],
	["My files", "▤"],
	["Recent", "◷"],
	["Trash", "⌑"],
];
function Glyph({ children, className = "" }) {
	return (
		<span aria-hidden="true" className={`glyph ${className}`}>
			{children}
		</span>
	);
}
function FileIcon({ file }) {
	if (file.kind === "folder")
		return (
			<span className={`folder-icon ${file.color}`}>
				<i />
			</span>
		);
	return (
		<span className={`file-icon ${file.color}`}>
			<b>{file.kind === "img" ? "▧" : file.kind.toUpperCase()}</b>
		</span>
	);
}

function formatBytes(bytes) {
	if (!bytes) return "0 B";
	const units = ["B", "KB", "MB", "GB", "TB"];
	const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
	return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function App() {
	const [files, setFiles] = useState([]);
	const [token, setToken] = useState("cookie");
	const [user, setUser] = useState(null);
	const [authLoading, setAuthLoading] = useState(true);
	const [authConnectionError, setAuthConnectionError] = useState("");
	const [folderPath, setFolderPath] = useState([]);
	const currentFolderId = folderPath.at(-1)?.id || null;
	const [query, setQuery] = useState("");
	const [section, setSection] = useState("My files");
	const [view, setView] = useState("grid");
	const [modal, setModal] = useState("");
	const [folderName, setFolderName] = useState("");
	const [selected, setSelected] = useState(null);
	const [menuFor, setMenuFor] = useState(null);
	const [apiOnline, setApiOnline] = useState(false);
	const [notice, setNotice] = useState("");
	const [movingFile, setMovingFile] = useState(null);
	const [folderChoices, setFolderChoices] = useState([]);
	const [moveTarget, setMoveTarget] = useState("");
	const [searchResults, setSearchResults] = useState(null);
	const [storageStats, setStorageStats] = useState(null);
	const uploadRef = useRef(null);

	useEffect(() => {
		if (!token) return;
		let cancelled = false;
		apiRequest("/auth/me")
			.then(({ user: currentUser }) => {
				if (cancelled) return;
				setUser(currentUser);
				setApiOnline(true);
				setAuthConnectionError("");
				setAuthLoading(false);
			})
			.catch((error) => {
				if (cancelled) return;
				setAuthLoading(false);
				if (error.status === 401) {
					setToken(null);
					setFolderPath([]);
				} else setAuthConnectionError("Could not reach the file service. Check that the backend is running, then refresh.");
			});
		return () => {
			cancelled = true;
		};
	}, [token]);

	useEffect(() => {
		if (!token || !user || !["My files", "Overview"].includes(section)) return;
		let cancelled = false;
		const path = currentFolderId ? `?parentId=${encodeURIComponent(currentFolderId)}` : "";
		apiRequest(`/files${path}`)
			.then((data) => {
				if (!cancelled) {
					setFiles(data.map(toDisplayFile));
					setApiOnline(true);
				}
			})
			.catch((error) => {
				if (cancelled) return;
				if (error.status === 401) {
					setToken(null);
					setUser(null);
				} else showNotice(error.message);
			});
		return () => {
			cancelled = true;
		};
	}, [token, user, currentFolderId, section]);

	useEffect(() => {
		if (!token || !user) return;
		apiRequest("/files/stats")
			.then(setStorageStats)
			.catch((error) => showNotice(error.message));
	}, [token, user, files]);

	useEffect(() => {
		const search = query.trim();
		if (!token || !user || !search) return;
		const timeout = window.setTimeout(() => {
			apiRequest(`/files/search?q=${encodeURIComponent(search)}`)
				.then((data) => setSearchResults({ query: search, ownerId: user.id, files: data.map(toDisplayFile) }))
				.catch((error) => showNotice(error.message));
		}, 250);
		return () => window.clearTimeout(timeout);
	}, [query, token, user]);

	const visibleFiles = useMemo(() => {
		const search = query.trim();
		if (!search) return files;
		if (searchResults?.query === search && searchResults.ownerId === user?.id) return searchResults.files;
		return files.filter((file) => file.name.toLowerCase().includes(search.toLowerCase()));
	}, [files, query, searchResults, user?.id]);
	function showNotice(message) {
		setNotice(message);
		window.setTimeout(() => setNotice(""), 2800);
	}

	function acceptAuthentication(currentUser) {
		setUser(currentUser);
		setToken("cookie");
		setFolderPath([]);
	}

	async function signOut() {
		try {
			await apiRequest("/auth/logout", { method: "POST" });
		} catch (error) {
			showNotice(`Could not complete sign out: ${error.message}`);
			return;
		}
		setToken(null);
		setUser(null);
		setFiles([]);
		setFolderPath([]);
		setSection("My files");
	}

	function openFolder(folder) {
		setFolderPath((current) => [...current, { id: folder.id, name: folder.name }]);
		setSection("My files");
	}

	function navigateToFolder(index) {
		setFolderPath((current) => current.slice(0, index + 1));
		setSection("My files");
	}

	async function createFolder(event) {
		event.preventDefault();
		const name = folderName.trim();
		if (!name) return;
		try {
			const saved = await apiRequest("/files/folders", { method: "POST", body: JSON.stringify({ name, parentId: currentFolderId }) });
			setFiles((current) => [toDisplayFile(saved), ...current]);
			setFolderName("");
			setModal("");
			showNotice(`“${name}” is ready`);
		} catch (error) {
			showNotice(error.message);
		}
	}

	async function addUploads(fileList) {
		const picked = Array.from(fileList || []);
		if (!picked.length) return;
		for (const file of picked) {
			const body = new FormData();
			body.append("file", file);
			if (currentFolderId) body.append("parentId", currentFolderId);
			try {
				const saved = await apiRequest("/files/upload", { method: "POST", body });
				setFiles((current) => [toDisplayFile(saved), ...current]);
			} catch (error) {
				showNotice(`${file.name}: ${error.message}`);
			}
		}
	}

	async function removeFile(file) {
		try {
			await apiRequest(`/files/${file.id}`, { method: "DELETE" });
			setFiles((current) => current.filter((item) => item.id !== file.id));
			setMenuFor(null);
			showNotice(`Moved “${file.name}” and its contents to trash`);
		} catch (error) {
			showNotice(error.message);
		}
	}

	async function restoreFile(file) {
		try {
			const saved = await apiRequest(`/files/${file.id}/restore`, { method: "PATCH" });
			await loadTrash();
			setMenuFor(null);
			showNotice(`Restored “${saved.name}”`);
		} catch (error) {
			showNotice(error.message);
		}
	}

	async function permanentlyDeleteFile(file) {
		if (!window.confirm(`Permanently delete “${file.name}”? This cannot be undone.`)) return;
		try {
			await apiRequest(`/files/${file.id}/permanent`, { method: "DELETE" });
			await loadTrash();
			setMenuFor(null);
			showNotice(`Deleted “${file.name}” permanently`);
		} catch (error) {
			showNotice(error.message);
		}
	}

	async function loadTrash() {
		try {
			const data = await apiRequest("/files/trash");
			setFiles(data.map(toDisplayFile));
		} catch (error) {
			showNotice(error.message);
		}
	}

	async function downloadFile(file) {
		try {
			await requestDownload(`/files/${file.id}/download`, file.name);
			setMenuFor(null);
		} catch (error) {
			showNotice(error.message);
		}
	}

	async function renameFile(file) {
		const name = window.prompt("Rename file", file.name)?.trim();
		if (!name || name === file.name) return setMenuFor(null);
		try {
			const saved = await apiRequest(`/files/${file.id}`, { method: "PATCH", body: JSON.stringify({ name }) });
			setFiles((current) => current.map((item) => (item.id === file.id ? toDisplayFile(saved) : item)));
			setMenuFor(null);
			showNotice(`Renamed to “${name}”`);
		} catch (error) {
			setMenuFor(null);
			showNotice(error.message);
		}
	}

	async function startMove(file) {
		try {
			const folders = await apiRequest("/files/folders");
			setFolderChoices(folders);
			setMoveTarget(file.parent_id || "");
			setMovingFile(file);
			setMenuFor(null);
		} catch (error) {
			showNotice(error.message);
		}
	}

	async function moveSelectedFile(event) {
		event.preventDefault();
		if (!movingFile) return;
		const parentId = moveTarget || null;
		if (parentId === (movingFile.parent_id || null)) {
			setMovingFile(null);
			return;
		}
		try {
			await apiRequest(`/files/${movingFile.id}/move`, { method: "PATCH", body: JSON.stringify({ parentId }) });
			setFiles((current) => current.filter((file) => file.id !== movingFile.id));
			if (folderPath.some((folder) => folder.id === movingFile.id)) setFolderPath([]);
			setMovingFile(null);
			showNotice(`Moved “${movingFile.name}”`);
		} catch (error) {
			showNotice(error.message);
		}
	}

	if (authLoading)
		return (
			<main className="auth-page">
				<div className="auth-loading">Connecting to your workspace…</div>
			</main>
		);
	if (!token || !user) return <AuthScreen onAuthenticated={acceptAuthentication} connectionError={authConnectionError} />;

	return (
		<div className="app-shell">
			<aside className="sidebar">
				<a className="brand" href="#home">
					<span className="brand-mark">
						<i />
						<i />
						<i />
						<i />
					</span>
					<span>
						folio<span className="brand-dot">.</span>
					</span>
				</a>
				<button className="new-button" onClick={() => setModal("new")}>
					<span>＋</span> New file <kbd>⌘ K</kbd>
				</button>
				<div className="nav-label">WORKSPACE</div>
				<nav>
					{navItems.map(([label, glyph]) => (
						<button
							key={label}
							className={`nav-item ${section === label ? "active" : ""}`}
							onClick={() => {
								setSection(label);
								if (label === "My files" || label === "Overview") setFolderPath([]);
								if (label === "Trash") {
									setFolderPath([]);
									loadTrash();
								}
								if (label === "Recent") {
									setFolderPath([]);
									apiRequest("/files")
										.then((data) => setFiles(data.map(toDisplayFile).sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))))
										.catch((error) => showNotice(error.message));
								}
							}}
						>
							<Glyph>{glyph}</Glyph>
							{label}
						</button>
					))}
				</nav>
				<div className="side-divider" />
				<div className="nav-label">YOUR STORAGE</div>
				<div className="storage-card">
					<div className="storage-copy">
						<span>Storage used</span>
						<b>
							{formatBytes(storageStats?.used_bytes || 0)}{" "}
							<small>of {formatBytes(storageStats?.quota_bytes || 10 * 1024 * 1024 * 1024)}</small>
						</b>
					</div>
					<div className="storage-track">
						<i
							style={{
								width: `${Math.min(
									100,
									storageStats?.quota_bytes
										? (storageStats.used_bytes / storageStats.quota_bytes) * 100
										: 0,
								)}%`,
							}}
						/>
					</div>
					<p>{storageStats ? `${storageStats.file_count} files · ${storageStats.folder_count} folders` : "Loading storage…"}</p>
				</div>
				<div className="side-spacer" />
				<div className="sync-card">
					<span className={`sync-dot ${apiOnline ? "online" : ""}`} />
					<div>
						<b>{apiOnline ? "Synced and safe" : "Local workspace"}</b>
						<small>{apiOnline ? "All files up to date" : "Connect MySQL API to sync"}</small>
					</div>
					<button
						aria-label="Sync status"
						onClick={() => showNotice(apiOnline ? "Everything is up to date" : "Start the backend to enable sync")}
					>
						↻
					</button>
				</div>
				<button className="profile" onClick={signOut} title="Sign out">
					<span className="avatar">
						{user.name
							.split(/\s+/)
							.map((part) => part[0])
							.join("")
							.slice(0, 2)
							.toUpperCase()}
					</span>
					<span>
						<b>{user.name}</b>
						<small>Sign out</small>
					</span>
					<span className="profile-more">↪</span>
				</button>
			</aside>

			<main className="main-panel">
				<header className="topbar">
					<div className="breadcrumb">
						<span>Workspace</span>
						<b>/</b>
						<button onClick={() => navigateToFolder(-1)}>My files</button>
						{folderPath.map((folder, index) => (
							<span className="crumb-part" key={folder.id}>
								<b>/</b>
								<button
									className={index === folderPath.length - 1 ? "current" : ""}
									onClick={() => navigateToFolder(index)}
								>
									{folder.name}
								</button>
							</span>
						))}
					</div>
					<div className="top-actions">
						<label className="search">
							<Glyph>⌕</Glyph>
							<input
								aria-label="Search files"
								placeholder="Search this folder..."
								value={query}
								onChange={(e) => setQuery(e.target.value)}
							/>
							<kbd>⌘ /</kbd>
						</label>
						<button
							className="icon-button notification"
							aria-label="Notifications"
							onClick={() => showNotice("You’re all caught up")}
						>
							♧<i />
						</button>
						<button className="help-button" onClick={() => showNotice("Tip: open a folder to see its contents")}>
							?
						</button>
					</div>
				</header>

				<div className="content">
					<section className="welcome-row">
						<div>
							<div className="eyebrow">
								<span className="eyebrow-line" /> YOUR SPACE, IN GOOD ORDER
							</div>
							<h1>
								{section === "My files" ? `Good morning, ${user.name.split(" ")[0]}` : section}
								<span className="wave">✳</span>
							</h1>
							<p>{folderPath.at(-1)?.name || "Everything you need, right where you left it."}</p>
						</div>
						<div className="welcome-actions">
							<button className="secondary-button" onClick={() => uploadRef.current?.click()}>
								<span>↑</span> Upload files
							</button>
							<button className="primary-button" onClick={() => setModal("folder")}>
								<span>＋</span> New folder
							</button>
							<input
								ref={uploadRef}
								type="file"
								multiple
								hidden
								onChange={(e) => {
									addUploads(e.target.files);
									e.target.value = "";
								}}
							/>
						</div>
					</section>

					<section className="storage-banner">
						<div className="banner-icon">✦</div>
						<div className="banner-message">
							<b>A little room for what’s next.</b>
							<span>
								You’ve used{" "}
								{storageStats?.quota_bytes
									? Math.round((storageStats.used_bytes / storageStats.quota_bytes) * 100)
									: 0}
								% of your available storage.
							</span>
						</div>
						<div className="banner-progress">
							<div>
								<span>{formatBytes(storageStats?.used_bytes || 0)}</span>
								<span>{formatBytes(storageStats?.quota_bytes || 10 * 1024 * 1024 * 1024)}</span>
							</div>
							<div className="banner-track">
								<i
									style={{
										width: `${Math.min(
											100,
											storageStats?.quota_bytes
												? (storageStats.used_bytes / storageStats.quota_bytes) * 100
												: 0,
										)}%`,
									}}
								/>
							</div>
						</div>
						<button className="banner-link" onClick={() => showNotice("Your plan has plenty of available storage")}>
							Manage storage <span>↗</span>
						</button>
						<button aria-label="Dismiss" className="banner-close" onClick={(e) => e.currentTarget.parentElement.remove()}>
							×
						</button>
					</section>

					<section className="quick-section">
						<div className="section-heading">
							<div>
								<h2>Quick access</h2>
								<p>The things you’ve been working on lately</p>
							</div>
							<button className="text-button" onClick={() => setSection("Recent")}>
								View recent <span>→</span>
							</button>
						</div>
						<div className="quick-grid">
							{files
								.filter((file) => file.kind !== "folder")
								.slice(0, 4)
								.map((file, i) => (
									<button className="quick-card" key={file.id} onClick={() => setSelected(file)}>
										<div className={`quick-preview preview-${i}`}>
											<FileIcon file={file} />
											<span className="preview-dots">···</span>
											{file.kind === "img" && <div className="photo-swatch" />}
											{file.kind === "pdf" && (
												<div className="pdf-lines">
													<i />
													<i />
													<i />
													<i />
												</div>
											)}
											{file.kind === "fig" && (
												<div className="fig-shapes">
													<i />
													<i />
													<i />
													<i />
												</div>
											)}
											{file.kind === "doc" && (
												<div className="doc-lines">
													<i />
													<i />
													<i />
												</div>
											)}
										</div>
										<div className="quick-meta">
											<b>{file.name}</b>
											<span>{file.modified}</span>
										</div>
									</button>
								))}
						</div>
					</section>

					<section className="files-section">
						<div className="section-heading files-heading">
							<div>
								<h2>{section === "My files" ? "All files" : section}</h2>
								<p>
									{visibleFiles.length} items <span className="heading-separator">·</span> Updated just now
								</p>
							</div>
							<div className="file-controls">
								<button className="sort-button" onClick={() => setFiles((current) => [...current].reverse())}>
									↕ <span>Last modified</span>
									<b>⌄</b>
								</button>
								<div className="view-toggle">
									<button
										className={view === "grid" ? "chosen" : ""}
										aria-label="Grid view"
										onClick={() => setView("grid")}
									>
										▦
									</button>
									<button
										className={view === "list" ? "chosen" : ""}
										aria-label="List view"
										onClick={() => setView("list")}
									>
										☷
									</button>
								</div>
							</div>
						</div>
						<div className={`file-grid ${view === "list" ? "list-view" : ""}`}>
							{visibleFiles.map((file) => (
								<article
									className="file-card"
									key={file.id}
									onDoubleClick={() => (file.kind === "folder" ? openFolder(file) : setSelected(file))}
								>
									<div className="file-card-top">
										<FileIcon file={file} />
										<button
											aria-label={`More options for ${file.name}`}
											className="more-button"
											onClick={(e) => {
												e.stopPropagation();
												setMenuFor(menuFor === file.id ? null : file.id);
											}}
										>
											···
										</button>
										{menuFor === file.id && (
											<div className="context-menu">
												<button
													onClick={() => {
														setSelected(file);
														setMenuFor(null);
													}}
												>
													File details
												</button>
												{section === "Trash" ? (
													<>
														<button onClick={() => restoreFile(file)}>Restore</button>
														<button onClick={() => permanentlyDeleteFile(file)}>Delete permanently</button>
													</>
												) : (
													<>
														{file.kind !== "folder" && <button onClick={() => downloadFile(file)}>Download</button>}
														<button onClick={() => renameFile(file)}>Rename</button>
														<button onClick={() => startMove(file)}>Move to folder…</button>
														<button onClick={() => removeFile(file)}>Move to trash</button>
													</>
												)}
											</div>
										)}
									</div>
									<b className="file-name">{file.name}</b>
									<div className="file-details">
										<span>{file.modified}</span>
										<i /> <span>{file.kind === "folder" ? `${file.child_count} items` : file.size}</span>
									</div>
								</article>
							))}
							{visibleFiles.length === 0 && (
								<div className="empty-state">
									<span>⌕</span>
									<b>{query ? "No files found" : "This folder is empty"}</b>
									<p>
										{query
											? "Try another search or add a new file."
											: "Upload a file or create a folder to get started."}
									</p>
								</div>
							)}
						</div>
					</section>
					<footer className="footer">
						<span>
							Made for the way you work <i>✦</i>
						</span>
						<span>
							{apiOnline ? "Private workspace · Changes sync automatically" : "Connecting to your workspace"} <b>•</b>{" "}
							<a
								href="#help"
								onClick={(e) => {
									e.preventDefault();
									showNotice("Folio file manager");
								}}
							>
								Help center
							</a>
						</span>
					</footer>
				</div>
			</main>

			{modal && (
				<div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setModal("")}>
					<form
						className="modal"
						onSubmit={
							modal === "folder"
								? createFolder
								: (e) => {
										e.preventDefault();
										setModal("folder");
									}
						}
					>
						<button type="button" className="modal-close" onClick={() => setModal("")}>
							×
						</button>
						<span className="modal-icon">{modal === "folder" ? "▰" : "＋"}</span>
						<h2>{modal === "folder" ? "Create a folder" : "Make space for something new"}</h2>
						<p>
							{modal === "folder"
								? "Give your new folder a name."
								: "Start with a folder or bring in files from your device."}
						</p>
						{modal === "folder" ? (
							<>
								<input
									autoFocus
									className="folder-input"
									placeholder="e.g. Project files"
									value={folderName}
									onChange={(e) => setFolderName(e.target.value)}
								/>
								<div className="modal-actions">
									<button type="button" className="secondary-button" onClick={() => setModal("")}>
										Cancel
									</button>
									<button className="primary-button" type="submit">
										Create folder
									</button>
								</div>
							</>
						) : (
							<div className="modal-options">
								<button type="button" onClick={() => setModal("folder")}>
									<span>▰</span>
									<b>New folder</b>
									<small>Keep related files together</small>
								</button>
								<button
									type="button"
									onClick={() => {
										setModal("");
										uploadRef.current?.click();
									}}
								>
									<span>↑</span>
									<b>Upload files</b>
									<small>From your computer</small>
								</button>
							</div>
						)}
					</form>
				</div>
			)}
			{selected && (
				<div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setSelected(null)}>
					<div className="modal detail-modal">
						<button className="modal-close" onClick={() => setSelected(null)}>
							×
						</button>
						<FileIcon file={selected} />
						<h2>{selected.name}</h2>
						<p>
							{selected.kind === "folder" ? selected.items : selected.size} <span>·</span> Modified {selected.modified}
						</p>
						<div className="detail-row">
							<span>Location</span>
							<b>My files</b>
						</div>
						<div className="detail-row">
							<span>Sync status</span>
							<b>
								<i className="sync-dot online" /> {apiOnline ? "Up to date" : "On this device"}
							</b>
						</div>
						<button className="primary-button detail-done" onClick={() => setSelected(null)}>
							Done
						</button>
					</div>
				</div>
			)}
			{movingFile && (
				<div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setMovingFile(null)}>
					<form className="modal" onSubmit={moveSelectedFile}>
						<button type="button" className="modal-close" onClick={() => setMovingFile(null)}>
							×
						</button>
						<span className="modal-icon">↗</span>
						<h2>Move “{movingFile.name}”</h2>
						<p>Choose a destination folder in your workspace.</p>
						<select className="folder-input" value={moveTarget} onChange={(event) => setMoveTarget(event.target.value)}>
							<option value="">My files (root)</option>
							{folderChoices.map((folder) => (
								<option key={folder.id} value={folder.id}>
									{folder.path_label}
								</option>
							))}
						</select>
						<div className="modal-actions">
							<button type="button" className="secondary-button" onClick={() => setMovingFile(null)}>
								Cancel
							</button>
							<button className="primary-button" type="submit">
								Move here
							</button>
						</div>
					</form>
				</div>
			)}
			{notice && (
				<div className="toast">
					<span>✓</span>
					{notice}
				</div>
			)}
		</div>
	);
}

function toDisplayFile(file) {
	const extension = (file.extension || "").replace(/^\./, "").toLowerCase();
	const imageTypes = ["jpg", "jpeg", "png", "gif", "webp", "svg"];
	const kind = file.kind === "folder" ? "folder" : imageTypes.includes(extension) ? "img" : extension || "file";
	const colors = { pdf: "red", fig: "violet", doc: "blue", docx: "blue", xls: "green", xlsx: "green", img: "orange" };
	return {
		...file,
		kind,
		color: file.kind === "folder" ? "blue" : colors[kind] || "blue",
		modified: new Date(file.updated_at || file.created_at).toLocaleDateString(),
		size: formatSize(file.size_bytes),
		child_count: Number(file.child_count || 0),
	};
}

function formatSize(bytes = 0) {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default App;
