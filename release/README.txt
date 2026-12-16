TaskMap — standalone release package
====================================

Requirements: none. Node.js is bundled in the runtime/ folder.

Windows
-------
Double-click  start.bat
Then open in your browser:  http://127.0.0.1:3100

Linux / macOS
-------------
    chmod +x start.sh runtime/node
    ./start.sh
Then open in your browser:  http://127.0.0.1:3100

Data
----
Tasks are stored in the data/ folder next to the launcher
(SQLite file: data/tasks.db). Back up that folder to keep your data.
Deleting the data folder resets the app to an empty state.

Settings
--------
PORT      port to listen on        (default 3100)
HOSTNAME  interface to bind to     (default 127.0.0.1; use 0.0.0.0 to expose)

Example (Linux / macOS):  PORT=8080 ./start.sh
