import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import { Resend } from "resend";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

  app.use(express.json({ limit: '10mb' }));

  // AI Endpoint - Clean & Stable Gemini Integration
  app.post("/api/ai", async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY || process.env.Gemini;
      
      if (!apiKey) {
        return res.status(500).json({ error: "API Key missing. Please set GEMINI_API_KEY in environment variables." });
      }

      const { contents, config, model } = req.body;
      const genAI = new GoogleGenAI({ apiKey });
      const modelName = model || "gemini-3-flash-preview";
      
      const response = await genAI.models.generateContent({
        model: modelName,
        contents,
        config
      });

      res.json({
        text: response.text,
        candidates: response.candidates
      });
    } catch (error: any) {
      console.error("AI Error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // API Routes (Health check)
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  app.post("/api/send-email", async (req, res) => {
    if (!resend) {
      return res.status(500).json({ error: "Email service not configured" });
    }

    const { to, subject, html } = req.body;

    try {
      const data = await resend.emails.send({
        from: "VeriBuy <onboarding@resend.dev>",
        to,
        subject,
        html,
      });

      res.json(data);
    } catch (error) {
      console.error("Error sending email:", error);
      res.status(500).json({ error: "Failed to send email" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
