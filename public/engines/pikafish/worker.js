/* Pikafish classic Worker adapter. Upstream binary remains unmodified. */
let engine;
const pending = [];
onmessage = ({ data }) => { if (engine) engine.send_command(data); else pending.push(data); };
try {
  importScripts('./pikafish.js');
  Pikafish({
    locateFile: name => new URL(name, self.location.href).href,
    read_stdout: line => postMessage(String(line)),
    printErr: line => { if (/abort|error|failed/i.test(line)) postMessage({ error: String(line) }); },
  }).then(module => {
    engine = module;
    for (const command of pending.splice(0)) engine.send_command(command);
  }).catch(error => postMessage({ error: String(error) }));
} catch (error) { postMessage({ error: String(error) }); }
