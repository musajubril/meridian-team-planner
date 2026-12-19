import { getServerConfig } from "@/server/config";
import type { DataRepository } from "./types";
import { LocalFileRepository } from "./local-repository";
import { SupabaseRepository } from "./supabase-repository";

const globalForRepo = globalThis as unknown as {
  __meridianRepository?: DataRepository;
};

export function getRepository(): DataRepository {
  if (globalForRepo.__meridianRepository) {
    return globalForRepo.__meridianRepository;
  }

  const config = getServerConfig();
  const repo: DataRepository =
    config.storageMode === "supabase" &&
    config.supabaseUrl &&
    config.supabaseServiceRoleKey
      ? new SupabaseRepository(config.supabaseUrl, config.supabaseServiceRoleKey)
      : new LocalFileRepository();

  globalForRepo.__meridianRepository = repo;
  return repo;
}
