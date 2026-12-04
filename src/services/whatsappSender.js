import * as messagingRepo from "../repositories/messaging.repository.js";

// Netcore's WhatsApp API (formerly Pepipost). Used when the provider's API URL is left empty.
const NETCORE_URL = "https://waapi.pepipost.com/api/v2/message/";

/** 98200 12345 or +91-98200-12345 → 919820012345, the format WhatsApp APIs expect. */
export function toWhatsAppNumber(mobile) {
    const digits = String(mobile || "").replace(/\D/g, "");
    if (digits.length === 10) return `91${digits}`;
    if (digits.length === 12 && digits.startsWith("91")) return digits;
    return null;
}

/**
 * Sends an approved WhatsApp template through the provider configured for
 * this brand/location, using the message set up for `messageType` under
 * Configuration → WhatsApp. `attributes` fill the template's {{1}}, {{2}}, …
 * in order. Throws with a readable reason when anything is missing or fails.
 */
// Set to false (or remove the logs) once WhatsApp is working
// const DEBUG = true;
// const log = (...args) => DEBUG && console.log("[whatsapp]", ...args);

export async function sendWhatsAppTemplate({ brandId, locationId, messageType, to, attributes }) {
    //   log("send requested", { brandId, locationId, messageType, to });

    const number = toWhatsAppNumber(to);
    if (!number) throw new Error(`No valid mobile number (got "${to}")`);

    const provider = await messagingRepo.resolveProvider(brandId, locationId);

    if (!provider) throw new Error("No WhatsApp provider is configured for this brand");
    if (!String(provider.provider).toLowerCase().includes("netcore")) {
        throw new Error(`Sending through ${provider.provider} isn't supported yet`);
    }

    const message = await messagingRepo.resolveMessage(brandId, locationId, 'follow_up');

    if (!message) throw new Error(`No WhatsApp message is set up for "${messageType}"`);

    const url = provider.apiUrl || NETCORE_URL;
    const payload = {
        message: [
            {
                recipient_whatsapp: number,
                recipient_type: "individual",
                message_type: "template",
                source: provider.senderId,
                "x-apiheader": messageType,
                type_template: [
                    {
                        name: message.templateName,
                        // WhatsApp rejects empty parameters, so blanks become a dash
                        attributes: attributes.map((a) => (a == null || a === "" ? "-" : String(a))),
                        language: { locale: message.language || "en", policy: "deterministic" },
                    },
                ],
            },
        ],
    };


    let res;
    try {
        res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${provider.authKey}` },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(15000),
        });
    } catch (err) {
        // Network problems: wrong URL, DNS, firewall, timeout

        throw new Error(`Couldn't reach Netcore: ${err.message}`);
    }

    const text = await res.text();


    let body = null;
    try { body = JSON.parse(text); } catch { /* not JSON; the raw text is logged above */ }

    if (!res.ok || body?.status === "error") {
        throw new Error(body?.message || body?.error?.message || `Netcore replied with ${res.status}: ${text.slice(0, 200)}`);
    }
    return body;
}