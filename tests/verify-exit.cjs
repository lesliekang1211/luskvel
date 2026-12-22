const { execFileSync } = require("node:child_process");
const path = require("node:path");
module.exports = (dir) => {
  const query =
    "SELECT count(*) AS n FROM blocks JOIN workspace ON doc_id=active_doc WHERE instr(content_json,'退出前')>0";
  execFileSync(
    "node",
    [
      "--no-warnings",
      "-e",
      "const db=new(require('node:sqlite').DatabaseSync)(process.argv[1],{readOnly:true});if(db.prepare(process.argv[2]).get().n!==1)process.exit(1);db.close()",
      path.join(dir, "workspace", "workspace.db"),
      query,
    ],
    { windowsHide: true },
  );
  console.log("PASS independent SQLite read after Go shutdown");
};
