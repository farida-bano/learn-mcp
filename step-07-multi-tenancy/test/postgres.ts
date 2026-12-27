// A throwaway Postgres that this test run owns: created, migrated, then deleted.
// Needs initdb and pg_ctl on PATH (macOS: brew install postgresql@17).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestProject } from "vite-plus/test/node";
import { migrate } from "../scripts/migrate.ts";

const freePort = () =>
	new Promise<number>((resolve) => {
		const server = createServer().listen(0, "127.0.0.1", () => {
			const { port } = server.address() as { port: number };
			server.close(() => resolve(port));
		});
	});

export default async function setup(project: TestProject) {
	const folder = mkdtempSync(join(tmpdir(), "learn-mcp-pg-"));
	const data = join(folder, "data");
	const port = await freePort();
	const run = (command: string, args: string[]) =>
		execFileSync(command, args, { stdio: "ignore" });
	const stop = () => {
		run("pg_ctl", ["-D", data, "-m", "immediate", "stop"]);
		rmSync(folder, { recursive: true, force: true });
	};

	try {
		run("initdb", ["-D", data, "-U", "postgres", "--auth=trust", "--encoding=UTF8"]);
	} catch (error) {
		throw new Error("initdb failed. Is Postgres installed and on PATH?", { cause: error });
	}
	const options = `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories=''`;
	run("pg_ctl", ["-D", data, "-o", options, "-l", join(folder, "log"), "-w", "start"]);

	// The server trusts local connections; the password only fills the URL.
	// "postgres" is a superuser and skips row-level security, like Neon's owner.
	const url = `postgres://postgres:test@127.0.0.1:${port}/postgres`;
	try {
		await migrate(url);
	} catch (error) {
		stop();
		throw error;
	}
	project.provide("databaseUrl", url);
	project.provide("appUrl", `postgres://stockroom_app:test@127.0.0.1:${port}/postgres`);
	return stop;
}

declare module "vite-plus/test" {
	interface ProvidedContext {
		databaseUrl: string;
		appUrl: string;
	}
}
