import { defineConfig } from "vite";
// Two pages: the landing page at / and the game at /play/.
export default defineConfig({ base: "/", build: { target: "es2022", rolldownOptions: { input: ["index.html", "play/index.html"] } } });
