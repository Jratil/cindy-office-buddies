'use strict';

// What differs between the systems the worker runs on, in one file for each. Everything else of the worker goes through the
// names below, so another system takes a file with the same ones and a line in FILES.
//
//   program                    the name of the CLI's file
//   home()                     the owner's home folder
//   folders(home)              where people install a CLI or tools of their own: [[slot, folder]]
//   shown(file, home)          a path as the owner reads it, the home folder written as ~
//   same(a, b)                 whether two paths name one place
//
//   checkFolder(folder)        throws unless it is the plain name of a folder on this computer
//   checkProgram(file, group)  throws unless a program may be run from there; its stamp otherwise
//   checkFormat(handle, size)  throws unless it is a native program
//   stamp(stat)                what tells one file, with its content, from any other
//   foreign(stat)              whether a file may be somebody else's to write, as far as the system says so
//   closed(stat, only)         whether a folder is the owner's to write, with `only` nobody else's to read either
//   open(file)                 a file opened to be read, never through a link
//
//   limits                     how long one page of the CLI's help may take, all a connection has to learn, and all there are
//   start({ executable, args, config, home, gate, input })
//                              one command of the CLI. `config` is the sign-in file it may read, `gate` its only way out
//                              (../shared/isolation.cjs). Throws LINE_TOO_LONG before anything runs
//   box                        the same for the program of an extension (../multica/extensions/box.cjs), null where the system
//                              cannot shut one in: extensions are not there then
//
//   git()                      the computer's own Git, or null; GIT_MISSING where the owner can install one
//   gitSettings(project)       settings of the owner that a folder looks changed without, as options of Git
//   gitRoot(folder)            the real path of a project, '' for a folder that is not looked into
//   gitFolder(text)            a path as Git prints it, '' unless it is a plain one
//   gitPath(folder)            a path as Git prints it
//   gitName(part)              whether a part of a branch name can be a file here
//   readGit(project, args, env), writeGit(project, args, env, scope)
//                              one command of Git that only reads, and one that makes a checkout
//
// What was started is `{ child, ended, end }`: `ended` resolves with { code, signal } and rejects when nothing was started,
// `end()` ends the program with everything it started.
const FILES = { darwin: './mac.cjs', win32: './windows.cjs' };

const systemOf = platform => (Object.hasOwn(FILES, platform) ? require(FILES[platform]) : null);
const system = systemOf(process.platform);

module.exports = { system, systemOf, limits: system?.limits ?? systemOf('darwin').limits };
