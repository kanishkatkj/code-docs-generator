import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { AddProject } from './AddProject.tsx';
import type { User } from './api.ts';
import { ExampleButton } from './ExampleButton.tsx';

export function Welcome({ deleted, onUser }: { deleted: boolean; onUser: (user: User) => void }) {
  useEffect(() => { document.title = 'Code docs'; }, []);
  return (
    <main className="welcome">
      <div>
        {deleted && <p role="status" className="warning">Your account and everything in it was deleted.</p>}
        <h1>Find your way around a codebase</h1>
        <p>Add a project to get an overview with diagrams, and a map of its routes, settings and files. Every entry opens the lines of code behind it.</p>
        <ExampleButton user={null} onUser={onUser} />
        <AddProject user={null} onUser={onUser} />
        <p className="small">You don't need an account. Without one, a project is only in this browser and is deleted after a day. <Link to="/signup">Create an account</Link> to keep your projects.</p>
        <p className="small">Works with JavaScript and TypeScript. Route lists need Express. Your code is read, never run.</p>
      </div>
      <Sign />
    </main>
  );
}

/** Part of this app's own server, drawn as a motorway sign. The connections are real. */
function Sign() {
  return (
    <figure className="sign">
      <svg viewBox="0 0 480 470" role="img" aria-label="app.ts leads to auth.ts and projects.ts. projects.ts leads to github.ts and read-zip.ts.">
        <g fill="none" stroke="#fff" strokeWidth="15">
          <path d="M96 400V64" />
          <path d="M96 366C96 322 150 318 226 318" strokeWidth="11" />
          <path d="M96 196C96 152 150 148 226 148" strokeWidth="11" />
        </g>
        <path d="M96 26l-26 44h52z" fill="#fff" />
        <circle cx="96" cy="232" r="13" fill="#0a4fa3" stroke="#fff" strokeWidth="7" />
        <g fill="#fff" fontSize="27" fontWeight="700">
          <text x="140" y="66">github.ts</text>
          <text x="242" y="157">read-zip.ts</text>
          <text x="130" y="241">projects.ts</text>
          <text x="242" y="327">auth.ts</text>
          <text x="60" y="438">app.ts</text>
        </g>
        <g fontSize="18" fill="#cfe0f7">
          <text x="140" y="91">downloads a project</text>
          <text x="242" y="182">unpacks a ZIP safely</text>
          <text x="242" y="352">signs people in</text>
        </g>
      </svg>
      <figcaption>Part of this app's own server</figcaption>
    </figure>
  );
}
