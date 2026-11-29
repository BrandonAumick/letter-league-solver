import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const dictionaryPath = fileURLToPath(new URL("./public/words.txt", import.meta.url));
const dictionaryBackupPath = fileURLToPath(new URL("./words.txt.original.bak", import.meta.url));
const customPremiumsPath = fileURLToPath(new URL("./public/custom-premiums.json", import.meta.url));

function dictionaryEditor() {
  return {
    name: "letter-league-dictionary-editor",
    configureServer(server) {
      server.middlewares.use("/api/custom-premiums", (request, response) => {
        response.setHeader("Content-Type", "application/json");
        response.setHeader("Cache-Control", "no-store");
        if (request.method !== "PUT") {
          response.writeHead(405);
          response.end(JSON.stringify({ error: "Use PUT to save multiplier edits." }));
          return;
        }

        let body = "";
        request.on("data", (chunk) => {
          body += chunk;
          if (body.length > 1024 * 1024) request.destroy();
        });
        request.on("end", () => {
          try {
            const { premiums } = JSON.parse(body);
            if (!premiums || typeof premiums !== "object" || Array.isArray(premiums)) {
              response.writeHead(400);
              response.end(JSON.stringify({ error: "Multiplier layout must be an object." }));
              return;
            }
            const entries = Object.entries(premiums);
            const validValues = new Set(["", "2l", "3l", "2w", "3w"]);
            if (entries.length > 10000 || entries.some(([key, value]) => !/^-?\d+,-?\d+$/.test(key) || !validValues.has(value))) {
              response.writeHead(400);
              response.end(JSON.stringify({ error: "Multiplier layout contains an invalid square." }));
              return;
            }
            writeFileSync(customPremiumsPath, `${JSON.stringify(premiums, null, 2)}\n`, "utf8");
            response.writeHead(200);
            response.end(JSON.stringify({ saved: entries.length }));
          } catch {
            response.writeHead(400);
            response.end(JSON.stringify({ error: "Could not save the multiplier layout." }));
          }
        });
      });

      server.middlewares.use("/api/dictionary/remove", (request, response) => {
        if (request.method !== "POST") {
          response.writeHead(405, { "Content-Type": "application/json" });
          response.end(JSON.stringify({ error: "Use POST to remove a word." }));
          return;
        }

        let body = "";
        request.on("data", (chunk) => {
          body += chunk;
          if (body.length > 256) request.destroy();
        });
        request.on("end", () => {
          try {
            const { word } = JSON.parse(body);
            if (typeof word !== "string" || !/^[a-z]{2,15}$/.test(word)) {
              response.writeHead(400, { "Content-Type": "application/json" });
              response.end(JSON.stringify({ error: "Word must contain 2 to 15 letters." }));
              return;
            }

            const original = readFileSync(dictionaryPath, "utf8");
            const lines = original.split(/\r?\n/);
            const remaining = lines.filter((line) => line.toLowerCase() !== word);
            const removed = lines.length - remaining.length;
            if (!removed) {
              response.writeHead(404, { "Content-Type": "application/json" });
              response.end(JSON.stringify({ error: "That word is not in the global list." }));
              return;
            }

            if (!existsSync(dictionaryBackupPath)) copyFileSync(dictionaryPath, dictionaryBackupPath);
            const newline = original.includes("\r\n") ? "\r\n" : "\n";
            writeFileSync(dictionaryPath, `${remaining.join(newline).replace(/(?:\r?\n)*$/, "")}${newline}`, "utf8");
            response.writeHead(200, { "Content-Type": "application/json" });
            response.end(JSON.stringify({ word, removed }));
          } catch {
            response.writeHead(400, { "Content-Type": "application/json" });
            response.end(JSON.stringify({ error: "Could not update the global word list." }));
          }
        });
      });
    },
  };
}

export default defineConfig({ plugins: [dictionaryEditor()] });
