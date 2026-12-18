import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

const initialFiles = [
  { id: 'folder-design', name: 'Design assets', kind: 'folder', modified: 'Today, 10:42 AM', color: 'violet', items: '12 items' },
  { id: 'folder-research', name: 'Research', kind: 'folder', modified: 'Yesterday', color: 'blue', items: '8 items' },
  { id: 'folder-project', name: 'Project brief', kind: 'folder', modified: 'Dec 14, 2026', color: 'orange', items: '4 items' },
  { id: 'file-brand', name: 'Brand guidelines.pdf', kind: 'pdf', modified: 'Today, 9:18 AM', size: '2.4 MB', color: 'red' },
  { id: 'file-roadmap', name: 'Product roadmap.fig', kind: 'fig', modified: 'Yesterday', size: '18.6 MB', color: 'violet' },
  { id: 'file-notes', name: 'Meeting notes.docx', kind: 'doc', modified: 'Dec 15, 2026', size: '840 KB', color: 'blue' },
  { id: 'file-metrics', name: 'Q4 metrics.xlsx', kind: 'xls', modified: 'Dec 12, 2026', size: '1.2 MB', color: 'green' },
  { id: 'file-cover', name: 'Cover-photo.jpg', kind: 'img', modified: 'Dec 10, 2026', size: '4.8 MB', color: 'orange' },
]

const navItems = [
  ['Overview', '◫'], ['My files', '▤'], ['Shared with me', '♧'], ['Recent', '◷'], ['Starred', '☆'], ['Trash', '⌑'],
]
const API = import.meta.env.VITE_API_URL || 'http://localhost:4000/api'

function Glyph({ children, className = '' }) { return <span aria-hidden="true" className={`glyph ${className}`}>{children}</span> }
function FileIcon({ file }) {
  if (file.kind === 'folder') return <span className={`folder-icon ${file.color}`}><i /></span>
  return <span className={`file-icon ${file.color}`}><b>{file.kind === 'img' ? '▧' : file.kind.toUpperCase()}</b></span>
}

function App() {
  const [files, setFiles] = useState(initialFiles)
  const [query, setQuery] = useState('')
  const [section, setSection] = useState('My files')
  const [view, setView] = useState('grid')
  const [modal, setModal] = useState('')
  const [folderName, setFolderName] = useState('')
  const [selected, setSelected] = useState(null)
  const [menuFor, setMenuFor] = useState(null)
  const [apiOnline, setApiOnline] = useState(false)
  const [notice, setNotice] = useState('')
  const uploadRef = useRef(null)

  useEffect(() => {
    fetch(`${API}/files`).then((response) => {
      if (!response.ok) throw new Error('API unavailable')
      return response.json()
    }).then((data) => {
      if (Array.isArray(data)) setFiles(data.map((file) => ({ ...file, kind: file.kind === 'folder' ? 'folder' : (file.extension || 'file').replace('.', ''), modified: new Date(file.updated_at || file.created_at).toLocaleDateString(), size: formatSize(file.size_bytes), color: file.kind === 'folder' ? 'blue' : 'blue' })))
      setApiOnline(true)
    }).catch(() => setApiOnline(false))
  }, [])

  const visibleFiles = useMemo(() => files.filter((file) => file.name.toLowerCase().includes(query.toLowerCase())), [files, query])
  const totalSize = '2.4 GB'
  const showNotice = (message) => { setNotice(message); window.setTimeout(() => setNotice(''), 2800) }

  async function createFolder(event) {
    event.preventDefault()
    const name = folderName.trim()
    if (!name) return
    const localFolder = { id: `folder-${Date.now()}`, name, kind: 'folder', modified: 'Just now', color: 'blue', items: '0 items' }
    setFiles((current) => [localFolder, ...current])
    if (apiOnline) {
      try {
        const response = await fetch(`${API}/folders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) })
        if (!response.ok) throw new Error('Folder sync failed')
        const saved = await response.json()
        setFiles((current) => current.map((file) => file.id === localFolder.id ? { ...localFolder, id: saved.id } : file))
      } catch { showNotice('Folder added locally. Server sync failed.') }
    }
    setFolderName(''); setModal(''); showNotice(`“${name}” is ready`)
  }

  async function addUploads(fileList) {
    const picked = Array.from(fileList || [])
    if (!picked.length) return
    const additions = picked.map((file, i) => ({ id: `upload-${Date.now()}-${i}`, name: file.name, kind: file.name.split('.').pop().toLowerCase(), modified: 'Just now', size: formatSize(file.size), color: 'blue' }))
    setFiles((current) => [...additions, ...current])
    if (apiOnline) {
      for (const file of picked) {
        const body = new FormData(); body.append('file', file)
        try {
          const response = await fetch(`${API}/files/upload`, { method: 'POST', body })
          if (!response.ok) throw new Error('Upload failed')
          const saved = await response.json()
          setFiles((current) => current.map((item) => item.name === file.name && item.id.startsWith('upload-') ? { ...item, id: saved.id } : item))
        } catch { showNotice('Added to this view. Upload sync failed.') }
      }
    } else showNotice(`${picked.length} ${picked.length === 1 ? 'file' : 'files'} added to this view`)
  }

  function removeFile(file) {
    setFiles((current) => current.filter((item) => item.id !== file.id)); setMenuFor(null)
    if (apiOnline) fetch(`${API}/files/${file.id}`, { method: 'DELETE' }).catch(() => {})
    showNotice(`Moved “${file.name}” to trash`)
  }

  async function renameFile(file) {
    const name = window.prompt('Rename file', file.name)?.trim()
    if (!name || name === file.name) return setMenuFor(null)
    setFiles((current) => current.map((item) => item.id === file.id ? { ...item, name, modified: 'Just now' } : item))
    setMenuFor(null)
    if (apiOnline) {
      const response = await fetch(`${API}/files/${file.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) }).catch(() => null)
      if (!response?.ok) showNotice('Renamed here. Server sync failed.')
      else showNotice(`Renamed to “${name}”`)
    } else showNotice(`Renamed to “${name}”`)
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#home"><span className="brand-mark"><i /><i /><i /><i /></span><span>folio<span className="brand-dot">.</span></span></a>
        <button className="new-button" onClick={() => setModal('new')}><span>＋</span> New file <kbd>⌘ K</kbd></button>
        <div className="nav-label">WORKSPACE</div>
        <nav>{navItems.map(([label, glyph]) => <button key={label} className={`nav-item ${section === label ? 'active' : ''}`} onClick={() => setSection(label)}><Glyph>{glyph}</Glyph>{label}{label === 'Trash' && <span className="nav-count">2</span>}</button>)}</nav>
        <div className="side-divider" />
        <div className="nav-label">YOUR STORAGE</div>
        <div className="storage-card"><div className="storage-copy"><span>Storage used</span><b>2.4 <small>of 10 GB</small></b></div><div className="storage-track"><i /></div><p>Plenty of room to grow</p></div>
        <div className="side-spacer" />
        <div className="sync-card"><span className={`sync-dot ${apiOnline ? 'online' : ''}`} /><div><b>{apiOnline ? 'Synced and safe' : 'Local workspace'}</b><small>{apiOnline ? 'All files up to date' : 'Connect MySQL API to sync'}</small></div><button aria-label="Sync status" onClick={() => showNotice(apiOnline ? 'Everything is up to date' : 'Start the backend to enable sync')}>↻</button></div>
        <button className="profile"><span className="avatar">JD</span><span><b>Jordan Davis</b><small>Personal workspace</small></span><span className="profile-more">···</span></button>
      </aside>

      <main className="main-panel">
        <header className="topbar"><div className="breadcrumb"><span>Workspace</span><b>/</b><strong>{section}</strong></div><div className="top-actions"><label className="search"><Glyph>⌕</Glyph><input aria-label="Search files" placeholder="Search anything..." value={query} onChange={(e) => setQuery(e.target.value)} /><kbd>⌘ /</kbd></label><button className="icon-button notification" aria-label="Notifications" onClick={() => showNotice('You’re all caught up')}>♧<i /></button><button className="help-button" onClick={() => showNotice('Tip: drag files here to upload')}>?</button></div></header>

        <div className="content">
          <section className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-line" /> YOUR SPACE, IN GOOD ORDER</div><h1>{section === 'My files' ? 'Good morning, Jordan' : section}<span className="wave">✳</span></h1><p>Everything you need, right where you left it.</p></div><div className="welcome-actions"><button className="secondary-button" onClick={() => uploadRef.current?.click()}><span>↑</span> Upload files</button><button className="primary-button" onClick={() => setModal('folder')}><span>＋</span> New folder</button><input ref={uploadRef} type="file" multiple hidden onChange={(e) => { addUploads(e.target.files); e.target.value = '' }} /></div></section>

          <section className="storage-banner"><div className="banner-icon">✦</div><div className="banner-message"><b>A little room for what’s next.</b><span>You’ve used 24% of your available storage.</span></div><div className="banner-progress"><div><span>2.4 GB</span><span>10 GB</span></div><div className="banner-track"><i /></div></div><button className="banner-link" onClick={() => showNotice('Your plan has plenty of available storage')}>Manage storage <span>↗</span></button><button aria-label="Dismiss" className="banner-close" onClick={(e) => e.currentTarget.parentElement.remove()}>×</button></section>

          <section className="quick-section"><div className="section-heading"><div><h2>Quick access</h2><p>The things you’ve been working on lately</p></div><button className="text-button" onClick={() => setSection('Recent')}>View recent <span>→</span></button></div><div className="quick-grid">{files.filter((file) => file.kind !== 'folder').slice(0, 4).map((file, i) => <button className="quick-card" key={file.id} onClick={() => setSelected(file)}><div className={`quick-preview preview-${i}`}><FileIcon file={file} /><span className="preview-dots">···</span>{file.kind === 'img' && <div className="photo-swatch" />}{file.kind === 'pdf' && <div className="pdf-lines"><i /><i /><i /><i /></div>}{file.kind === 'fig' && <div className="fig-shapes"><i /><i /><i /><i /></div>}{file.kind === 'doc' && <div className="doc-lines"><i /><i /><i /></div>}</div><div className="quick-meta"><b>{file.name}</b><span>{file.modified}</span></div></button>)}</div></section>

          <section className="files-section"><div className="section-heading files-heading"><div><h2>{section === 'My files' ? 'All files' : section}</h2><p>{visibleFiles.length} items <span className="heading-separator">·</span> Updated just now</p></div><div className="file-controls"><button className="sort-button" onClick={() => setFiles((current) => [...current].reverse())}>↕ <span>Last modified</span><b>⌄</b></button><div className="view-toggle"><button className={view === 'grid' ? 'chosen' : ''} aria-label="Grid view" onClick={() => setView('grid')}>▦</button><button className={view === 'list' ? 'chosen' : ''} aria-label="List view" onClick={() => setView('list')}>☷</button></div></div></div>
            <div className={`file-grid ${view === 'list' ? 'list-view' : ''}`}>{visibleFiles.map((file) => <article className="file-card" key={file.id} onDoubleClick={() => file.kind === 'folder' ? showNotice(`Opened ${file.name}`) : setSelected(file)}><div className="file-card-top"><FileIcon file={file} /><button aria-label={`More options for ${file.name}`} className="more-button" onClick={(e) => { e.stopPropagation(); setMenuFor(menuFor === file.id ? null : file.id) }}>···</button>{menuFor === file.id && <div className="context-menu"><button onClick={() => { setSelected(file); setMenuFor(null) }}>File details</button><button onClick={() => renameFile(file)}>Rename</button><button onClick={() => removeFile(file)}>Move to trash</button></div>}</div><b className="file-name">{file.name}</b><div className="file-details"><span>{file.modified}</span><i /> <span>{file.kind === 'folder' ? file.items : file.size}</span></div></article>)}{visibleFiles.length === 0 && <div className="empty-state"><span>⌕</span><b>No files found</b><p>Try another search or add a new file.</p></div>}</div>
          </section>
          <footer className="footer"><span>Made for the way you work <i>✦</i></span><span>{apiOnline ? 'Changes sync automatically' : 'Demo data · Start backend to connect'} <b>•</b> <a href="#help" onClick={(e) => { e.preventDefault(); showNotice('Folio file manager') }}>Help center</a></span></footer>
        </div>
      </main>

      {modal && <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setModal('')}><form className="modal" onSubmit={modal === 'folder' ? createFolder : (e) => { e.preventDefault(); setModal('folder') }}><button type="button" className="modal-close" onClick={() => setModal('')}>×</button><span className="modal-icon">{modal === 'folder' ? '▰' : '＋'}</span><h2>{modal === 'folder' ? 'Create a folder' : 'Make space for something new'}</h2><p>{modal === 'folder' ? 'Give your new folder a name.' : 'Start with a folder or bring in files from your device.'}</p>{modal === 'folder' ? <><input autoFocus className="folder-input" placeholder="e.g. Project files" value={folderName} onChange={(e) => setFolderName(e.target.value)} /><div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setModal('')}>Cancel</button><button className="primary-button" type="submit">Create folder</button></div></> : <div className="modal-options"><button type="button" onClick={() => setModal('folder')}><span>▰</span><b>New folder</b><small>Keep related files together</small></button><button type="button" onClick={() => { setModal(''); uploadRef.current?.click() }}><span>↑</span><b>Upload files</b><small>From your computer</small></button></div>}</form></div>}
      {selected && <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setSelected(null)}><div className="modal detail-modal"><button className="modal-close" onClick={() => setSelected(null)}>×</button><FileIcon file={selected} /><h2>{selected.name}</h2><p>{selected.kind === 'folder' ? selected.items : selected.size} <span>·</span> Modified {selected.modified}</p><div className="detail-row"><span>Location</span><b>My files</b></div><div className="detail-row"><span>Sync status</span><b><i className="sync-dot online" /> {apiOnline ? 'Up to date' : 'On this device'}</b></div><button className="primary-button detail-done" onClick={() => setSelected(null)}>Done</button></div></div>}
      {notice && <div className="toast"><span>✓</span>{notice}</div>}
    </div>
  )
}

function formatSize(bytes = 0) { if (bytes < 1024) return `${bytes} B`; if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`; return `${(bytes / (1024 * 1024)).toFixed(1)} MB` }

export default App
