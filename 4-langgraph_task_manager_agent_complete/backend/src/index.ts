import express from "express";
import cors from "cors";
// Import the router for handling agent-related routes
// this is only an alias which points to the actual router defined in ./routes/graph
// the alias is already defined inside ./routes/graph.ts on the line 5
import AgentRouter from "./routes/graph";
import { env } from "./utils/env";

const app = express();

app.use(express.json());

app.use(
  cors({
    origin: "http://localhost:3000",
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"],
    credentials: false,
  })
);

app.use("/agent", AgentRouter);

app.listen(env.PORT, () => {
  console.log(`Server is now running on port: ${env.PORT}`);
});
