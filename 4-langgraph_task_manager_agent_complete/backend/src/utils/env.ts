import dotenv from "dotenv";
dotenv.config();

import { z } from "zod";

const EnvSchema = z.object({
  // OPENAI_API_KEY: z.string().min(1, "Api key is needed"),
  // OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  PORT: z.string(),
  GROQ_API_KEY: z.string().min(1, "GROQ Api key is needed"),
  GROQ_MODEL: z.string().default("qwen/qwen3.8-27b"),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  throw new Error("Error while parsing env");
}

const raw = parsed.data;

// Export the environment variables as a frozen object
// frozen object means its properties cannot be modified after creation
// example: env.PORT = "3000" cannot be changed after this export
// This ensures that the environment variables remain consistent throughout the application
// and if the program tries to modify them, it will throw an error kind of like a TypeError 
// for example
// env.PORT = "3000"; // This will throw an error because the object is frozen
// the error message will be something like:
// TypeError: Cannot assign to read only property 'PORT' of object '#<Object>'
export const env = Object.freeze({
  // With Open API
  // OPENAI_API_KEY: raw.OPENAI_API_KEY,
  // OPENAI_MODEL: raw.OPENAI_MODEL,

  // With GROQ
  GROQ_API_KEY: raw.GROQ_API_KEY,
  GROQ_MODEL: raw.GROQ_MODEL,

  PORT: raw.PORT,
});
