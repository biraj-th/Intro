const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

const root = __dirname;
const messagesFile = path.join(root, "data", "messages.json");
const port = Number(process.env.PORT) || 3000;
const maxBodyBytes = 10 * 1024;
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
};

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(payload));
}

async function readJsonBody(request) {
  let size = 0;
  const chunks = [];

  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBodyBytes) {
      const error = new Error("Request body is too large.");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Please send valid JSON.");
    error.statusCode = 400;
    throw error;
  }
}

async function saveMessage(request, response) {
  if (!request.headers["content-type"]?.startsWith("application/json")) {
    return sendJson(response, 415, { error: "Content-Type must be application/json." });
  }

  try {
    const body = await readJsonBody(request);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";

    if (name.length < 1 || name.length > 80) {
      return sendJson(response, 400, { error: "Name must be between 1 and 80 characters." });
    }
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJson(response, 400, { error: "Please provide a valid email address." });
    }
    if (message.length < 1 || message.length > 2000) {
      return sendJson(response, 400, { error: "Message must be between 1 and 2000 characters." });
    }

    await fs.mkdir(path.dirname(messagesFile), { recursive: true });
    let messages = [];
    try {
      messages = JSON.parse(await fs.readFile(messagesFile, "utf8"));
      if (!Array.isArray(messages)) {
        throw new Error("Stored messages must be a JSON array.");
      }
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw error;
      }
    }

    messages.push({ name, email, message, receivedAt: new Date().toISOString() });
    await fs.writeFile(messagesFile, `${JSON.stringify(messages, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    return sendJson(response, 201, { message: "Thanks for reaching out! Your message has been received." });
  } catch (error) {
    if (error.statusCode) {
      return sendJson(response, error.statusCode, { error: error.message });
    }
    console.error("Could not save contact message:", error);
    return sendJson(response, 500, { error: "We couldn’t save your message. Please try again later." });
  }
}

async function serveFile(request, response) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    response.writeHead(400);
    return response.end("Bad request");
  }

  const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
  const filePath = path.resolve(root, relativePath);
  if (!filePath.startsWith(`${root}${path.sep}`)) {
    response.writeHead(403);
    return response.end("Forbidden");
  }

  try {
    const content = await fs.readFile(filePath);
    const contentType = contentTypes[path.extname(filePath).toLowerCase()];
    if (!contentType) {
      response.writeHead(404);
      return response.end("Not found");
    }
    response.writeHead(200, {
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
    });
    return response.end(content);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EISDIR") {
      response.writeHead(404);
      return response.end("Not found");
    }
    console.error("Could not serve requested file:", error);
    response.writeHead(500);
    return response.end("Internal server error");
  }
}

const server = http.createServer((request, response) => {
  if (request.method === "POST" && request.url === "/api/contact") {
    return saveMessage(request, response);
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD, POST" });
    return response.end("Method not allowed");
  }
  return serveFile(request, response);
});

server.listen(port, () => {
  console.log(`Biraj's portfolio is running at http://localhost:${port}`);
});
