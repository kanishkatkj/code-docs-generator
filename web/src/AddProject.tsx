import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, messageOf, type Project, type User } from './api.ts';
import { FolderError, fromDrop, fromPicker, packFolder, type Found } from './folder.ts';

/** Without an account, the first project makes the person a guest. */
export function AddProject({ user, onUser }: { user: User | null; onUser: (user: User) => void }) {
  const [link, setLink] = useState('');
  const [reading, setReading] = useState('');
  const [problem, setProblem] = useState('');
  const [over, setOver] = useState(false);
  const folders = useRef<HTMLInputElement>(null);
  const zips = useRef<HTMLInputElement>(null);
  const go = useNavigate();

  async function add(what: string, work: () => Promise<Project>) {
    setProblem('');
    setReading(what);
    try {
      // Asked again for guests too, because their day may be over.
      const me = user && !user.guest ? user : await api.guest();
      const { id } = await work();
      onUser(me);
      go(`/projects/${id}`);
    } catch (err) {
      setProblem(err instanceof FolderError ? err.message : messageOf(err));
      setReading('');
    }
  }
  function addLink(e: FormEvent) {
    e.preventDefault();
    void add(link.trim(), () => api.addLink(link));
  }
  function addZip(file?: File) {
    if (!file || reading) return;
    if (!/\.zip$/i.test(file.name)) setProblem('Choose a project folder or a ZIP file.');
    else void add(file.name, () => api.addFile('zip', file, file.name));
  }
  const addFolder = (name: string, find: () => Promise<{ name: string; found: Found[] }>) => add(name, async () => {
    const { found } = await find().catch(() => { throw new FolderError('This folder could not be read. Try choosing it instead of dropping it.'); });
    return api.addFile('folder', new Blob([await packFolder(found)]), `${name}.zip`);
  });
  function drop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    if (reading) return;
    const entry = e.dataTransfer.items[0]?.webkitGetAsEntry();
    if (entry?.isDirectory) void addFolder(entry.name, () => fromDrop(entry as FileSystemDirectoryEntry));
    else addZip(e.dataTransfer.files[0]);
  }

  return (
    <section className={over ? 'add over' : 'add'} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <form onSubmit={addLink}>
        <label htmlFor="link">Public GitHub link</label>
        <div className="row">
          <input id="link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://github.com/owner/project" required disabled={!!reading} autoComplete="off" spellCheck={false} />
          <button className="button" disabled={!!reading}>Add project</button>
        </div>
      </form>
      <div>
        <p className="label">Or from this device</p>
        <div className="row">
          <button className="button plain" disabled={!!reading} onClick={() => folders.current?.click()}>Choose a folder</button>
          <button className="button plain" disabled={!!reading} onClick={() => zips.current?.click()}>Choose a ZIP file</button>
        </div>
        <input ref={folders} type="file" webkitdirectory="" hidden aria-label="Project folder" onChange={(e) => {
          const { name, found } = fromPicker(e.target.files ?? []);
          if (name) void addFolder(name, async () => ({ name, found }));
          e.target.value = '';
        }} />
        <input ref={zips} type="file" accept=".zip" hidden aria-label="ZIP file" onChange={(e) => { addZip(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      <p role="status" className="status">{reading && `Reading ${reading}. This usually takes a few seconds.`}</p>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <p className="small">
        You can also drop a folder or ZIP here. From a folder, only code and text files are sent, without <code>node_modules</code> or files like <code>.env</code>. Passwords and keys inside
        other files are hidden where they are recognised. Some can be missed, so remove real ones first.
      </p>
    </section>
  );
}
