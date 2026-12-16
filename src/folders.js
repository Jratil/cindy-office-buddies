// Which project a conversation belongs to, from the folder its agent works in. Cindy keeps the two apart
// (a task may run in any folder of its project) and its sidebar goes by the project, but a plugin is told
// the folder only: the session list names no project, and observe.projectTasks leaves out what runs in a
// project's folders below its own. So it is worked out here the way Cindy does it for a task that comes with
// a folder alone (nearestVisibleProject): a worktree counts as its repository, and from there upwards the
// first folder that is a registered project is the one. Pure, so it can be tested.

/** A worktree, or a folder in one, by the folders Cindy and the agents keep them in (maker-shared worktreePaths.ts). */
const WORKTREE = /^(.+?)[\\/]+(?:\.(?:cindy-|xdt-)?worktrees|\.claude[\\/]+worktrees)[\\/]+[^\\/]/;

/** The folder a session's project is looked for from: its working folder, a worktree as its repository. */
export function projectRootOf(workingDir) {
  if (typeof workingDir !== 'string' || !workingDir) return '';
  const m = WORKTREE.exec(workingDir);
  return (m ? m[1] : workingDir).replace(/[\\/]+$/, '');
}

/** A folder and the ones above it, the nearest first, without the top itself (/, C:\). */
export function foldersUp(folder) {
  const out = [];
  let f = typeof folder === 'string' ? folder.replace(/[\\/]+$/, '') : '';
  while (f && !/^[A-Za-z]:$/.test(f)) {
    out.push(f);
    f = f.slice(0, Math.max(0, f.lastIndexOf('/'), f.lastIndexOf('\\'))).replace(/[\\/]+$/, '');
  }
  return out;
}

/** What Cindy said of folders so far: whether each is a registered project. */
export class ProjectFolders {
  constructor() {
    this.known = new Map(); // folder → true or false
  }

  /** Keep what Cindy said of a folder. Returns whether that is news. */
  learn(folder, is) {
    if (this.known.get(folder) === is) return false;
    this.known.set(folder, is);
    return true;
  }

  /** The project a folder is in: itself or the nearest one above it, '' for none, null while that is not known. */
  projectOf(folder) {
    for (const f of foldersUp(folder)) {
      const is = this.known.get(f);
      if (is) return f;
      if (is === undefined) return null;
    }
    return '';
  }

  /** The same as far as is known, '' for none: a folder not asked about yet may turn out to be a nearer one. */
  nearest(folder) {
    return foldersUp(folder).find((f) => this.known.get(f)) || '';
  }

  /** The folder to ask about next to know which project `folder` is in, or '' when it is known. */
  unknown(folder) {
    const up = foldersUp(folder);
    const i = up.findIndex((f) => this.known.get(f) !== false);
    return i >= 0 && !this.known.has(up[i]) ? up[i] : '';
  }

  /**
   * Of the folders old conversations ran in, the ones to ask about: one inside another of them, or inside a
   * known project, may be a project of its own or just a folder there, and so may the ones it is inside.
   */
  unsure(folders) {
    const all = new Set(folders);
    const out = new Set();
    for (const folder of all) {
      const above = foldersUp(folder).slice(1).filter((f) => all.has(f) || this.known.get(f));
      if (above.length) for (const f of [folder, ...above]) if (!this.known.has(f)) out.add(f);
    }
    return out;
  }
}
