const DIAGNOSTIC_MARKERS = [
  "SQL Validation Error",
  "Column '",
  "Table '",
  "Invalid JOIN",
  "Row Multiplication",
  "Oracle SQL error",
  "ORA-",
];

const ERROR_PATTERNS: Array<[RegExp, string]> = [
  [
    /Network is unreachable/i,
    "Unable to reach the server. Check that the host and port are correct and the database is running.",
  ],
  [
    /Connection refused/i,
    "Connection was refused. The server may not be running or a firewall is blocking access.",
  ],
  [
    /timed ?out/i,
    "Connection timed out. The server is not responding — it may be overloaded or unreachable.",
  ],
  [
    /connectTimeoutMS|socketTimeoutMS|Timeout/i,
    "Connection timed out. The server is not responding — it may be overloaded or unreachable.",
  ],
  [
    /Access denied|Login failed|Authentication failed|Login incorrect/i,
    "Login failed. Please verify your username and password.",
  ],
  [
    /Unknown database|database.*does not exist/i,
    "The specified database was not found. Check the database name.",
  ],
  [
    /Can't connect to.*MySQL/i,
    "Unable to connect to the MySQL server. Verify the host and port.",
  ],
  [
    /could not connect to server/i,
    "Unable to connect to the database server. Verify the host and port.",
  ],
  [
    /Topology Description|ServerDescription|AutoReconnect/i,
    "Cannot reach the database server. It may be offline or the connection details are wrong.",
  ],
  [
    /password authentication failed|no password supplied/i,
    "Login failed. Please verify your username and password.",
  ],
  [
    /1065|Query was empty/i,
    "The generated SQL query was empty. Please try rephrasing your question.",
  ],
];

export function friendlyError(raw: string): string {
  if (!raw) {
    return "Unknown error occurred.";
  }

  for (const marker of DIAGNOSTIC_MARKERS) {
    if (raw.includes(marker)) {
      return raw.replace(/\s+/g, " ").trim().slice(0, 300);
    }
  }

  for (const [pattern, friendly] of ERROR_PATTERNS) {
    if (pattern.test(raw)) {
      return friendly;
    }
  }

  const cleaned = raw.replace(/\s+/g, " ").trim();
  return cleaned.length > 200 ? `${cleaned.slice(0, 200)}...` : cleaned;
}
