import prisma from "../config/prisma.js";
import {Response, Request} from "express";
import { countContact } from "../services/usage.service.js";
import { shouldReply } from "../utils/reply-rules.js";

const ANSWERED_TYPES = ["conversation", "imageMessage", "audioMessage"];

export const handleEvolutionWebhook = async (req: Request, res: Response) => {
  try {
    const { event, data, instance } = req.body ?? {};
    if (typeof instance !== 'string') return res.status(400).json({ error: "Instance manquante." });
    const io = req.app.get('io');
    switch (event) {
      case "connection.update": {
        // n8n transmet "status" ; Evolution envoie "state" en direct
        const state = data?.status ?? data?.state;
        const status = state === "open" ? "CONNECTED" : state === "connecting" ? "CONNECTING" : "DISCONNECTED";
        const update = { status, isActive: state === "open" } as const;
        await prisma.agent.updateMany({ where: { instanceName: instance }, data: update });
        io.to(instance).emit('status_update', { instance, ...update });
        break;
      }

      case "messages.upsert": {
        const agent = await prisma.agent.findUnique({ where: { instanceName: instance }, include: { user: true } });
        if (!agent) return res.json({});
        const { user, ...workflowData } = agent;
        if (user.suspendedAt) return res.json({});
        // Sans agent dans la réponse, n8n s'arrête et le client ne reçoit rien
        const phone = String(data?.from ?? '').split('@')[0].replace(/\D/g, '');
        if (!shouldReply(agent.replyMode, agent.contacts, phone)) return res.json({});
        if (phone && ANSWERED_TYPES.includes(data?.type) && !(await countContact(user, phone))) return res.json({});
        return res.json(workflowData);
      }
    }

    res.status(200).send("OK");
  } catch (error) {
    console.error("Webhook Error:", error);
    res.status(500).json({ error: "Internal Error" });
  }
};