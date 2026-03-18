const { GoogleGenAI } = require("@google/genai");

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY || process.env.Gemini;
    if (!apiKey) {
      return { 
        statusCode: 500, 
        body: JSON.stringify({ error: "Gemini API key is missing in Netlify settings." }) 
      };
    }

    const { contents, config, model } = JSON.parse(event.body || "{}");
    const genAI = new GoogleGenAI({ apiKey });
    const modelName = model || "gemini-3-flash-preview";
    
    const response = await genAI.models.generateContent({
      model: modelName,
      contents,
      config
    });

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: response.text,
        candidates: response.candidates
      }),
    };
  } catch (error) {
    console.error("Netlify AI Error:", error);
    return {
      statusCode: 500,
      body: JSON.stringify({ error: error.message }),
    };
  }
};
