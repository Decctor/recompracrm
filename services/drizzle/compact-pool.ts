// Import de efeito colateral: deve ser o PRIMEIRO import do arquivo da rota. Ver ./pool-profile.ts.
import { COMPACT_DATABASE_POOL_PROFILE, setDatabasePoolProfile } from "./pool-profile";

setDatabasePoolProfile(COMPACT_DATABASE_POOL_PROFILE);
