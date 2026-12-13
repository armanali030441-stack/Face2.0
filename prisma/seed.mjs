import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { createBootstrapAccountIfMissing } from "./seed-bootstrap.mjs";

const prisma = new PrismaClient();

const features = [
  {
    key: "face_studio",
    name: "Face Studio",
    description: "Core face capture and workspace tools.",
  },
  {
    key: "ai_processing",
    name: "AI Processing",
    description: "Local, open-source model processing.",
  },
  {
    key: "live_sessions",
    name: "Live Sessions",
    description: "Real-time collaboration capabilities.",
  },
];

async function main() {
  const bootstrapAccounts = [
    {
      role: "SUPER_ADMIN",
      title: "Super Admin",
      email: process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase(),
      password: process.env.SUPER_ADMIN_PASSWORD,
      prefix: "SUPER_ADMIN",
    },
    {
      role: "ADMIN",
      title: "Admin",
      email: process.env.ADMIN_EMAIL?.trim().toLowerCase(),
      password: process.env.ADMIN_PASSWORD,
      prefix: "ADMIN",
    },
  ];

  for (const account of bootstrapAccounts) {
    if (Boolean(account.email) !== Boolean(account.password)) {
      throw new Error(
        `${account.prefix}_EMAIL and ${account.prefix}_PASSWORD must be supplied together.`,
      );
    }
    if (account.password && account.password.length < 12) {
      throw new Error(`${account.prefix}_PASSWORD must contain at least 12 characters.`);
    }
  }

  if (
    bootstrapAccounts[0].email &&
    bootstrapAccounts[0].email === bootstrapAccounts[1].email
  ) {
    throw new Error("Admin and Super Admin bootstrap emails must be different.");
  }

  await prisma.platformSettings.upsert({
    where: { id: "global" },
    update: {},
    create: { id: "global", freeModeEnabled: true },
  });

  const savedFeatures = [];
  for (const feature of features) {
    savedFeatures.push(
      await prisma.feature.upsert({
        where: { key: feature.key },
        update: {},
        create: { ...feature, enabled: true, freeModeIncluded: true },
      }),
    );
  }

  const freePlan = await prisma.plan.upsert({
    where: { code: "free" },
    update: { enabled: true, isFree: true, amountMinor: 0 },
    create: {
      code: "free",
      name: "Free",
      description: "Free access controlled by platform feature settings.",
      amountMinor: 0,
      enabled: true,
      isFree: true,
    },
  });

  for (const feature of savedFeatures) {
    await prisma.planFeature.upsert({
      where: { planId_featureId: { planId: freePlan.id, featureId: feature.id } },
      update: { enabled: true },
      create: { planId: freePlan.id, featureId: feature.id, enabled: true },
    });
  }

  const configuredAccounts = bootstrapAccounts.filter(
    (account) => account.email && account.password,
  );
  for (const account of configuredAccounts) {
    const created = await createBootstrapAccountIfMissing(
      prisma.user,
      account,
      await bcrypt.hash(account.password, 12),
    );
    console.info(
      created
        ? `${account.title} bootstrap account created for ${account.email}.`
        : `${account.title} bootstrap account already exists; existing role and activation were preserved.`,
    );
  }

  if (configuredAccounts.length === 0) {
    console.warn(
      "No administrator created. Set the ADMIN_EMAIL/ADMIN_PASSWORD or SUPER_ADMIN_EMAIL/SUPER_ADMIN_PASSWORD pair before seeding to bootstrap one.",
    );
  }
}

main()
  .catch((error) => {
    console.error(
      "FaceWeb seed failed:",
      error instanceof Error ? error.name : "UnknownError",
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
