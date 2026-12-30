import prisma from "../config/prisma.js";
import {Response, Request} from "express";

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

      case "messages.upsert":
        const workflowData = await prisma.agent.findFirst({
          where: {
            instanceName: instance
          }
         
        });
       
        return res.status(200).json(workflowData);
    }

    res.status(200).send("OK");
  } catch (error) {
    console.error("Webhook Error:", error);
    res.status(500).json({ error: "Internal Error" });
  }
};