export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { text, locale = "en-US" } = req.body || {};

    if (!text || typeof text !== "string") {
      return res.status(400).json({ error: "Text is required" });
    }

    const region = process.env.AZURE_SPEECH_REGION;
    const key = process.env.AZURE_SPEECH_KEY;

    if (!region || !key) {
      return res.status(500).json({ error: "Azure settings missing" });
    }

    // UK: female voice | US: male voice
    const selectedLocale = locale === "en-GB" ? "en-GB" : "en-US";
    const voices = {
      "en-US": "en-US-GuyNeural",
      "en-GB": "en-GB-SoniaNeural"
    };

    const voice = voices[selectedLocale];

    const safeText = text.replace(/[<>&"']/g, char => ({
      "<": "&lt;",
      ">": "&gt;",
      "&": "&amp;",
      '"': "&quot;",
      "'": "&apos;"
    })[char]);

    const ssml = `
      <speak version="1.0"
        xmlns="http://www.w3.org/2001/10/synthesis"
        xml:lang="${selectedLocale}">
        <voice name="${voice}">${safeText}</voice>
      </speak>`;

    const response = await fetch(
      `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`,
      {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": key,
          "Content-Type": "application/ssml+xml",
          "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3"
        },
        body: ssml
      }
    );

    if (!response.ok) {
      return res.status(502).json({
        error: "Azure Speech request failed",
        status: response.status
      });
    }

    const audio = Buffer.from(await response.arrayBuffer());
    res.setHeader("Content-Type", "audio/mpeg");
    // Prevent previously cached audio from masking the voice change.
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(audio);

  } catch (error) {
    return res.status(500).json({ error: "Speech service error" });
  }
}
