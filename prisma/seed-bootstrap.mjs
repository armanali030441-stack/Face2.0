export async function createBootstrapAccountIfMissing(userModel, account, passwordHash) {
  const result = await userModel.createMany({
    data: [
      {
        email: account.email,
        name: account.title,
        passwordHash,
        role: account.role,
        isActive: true,
      },
    ],
    skipDuplicates: true,
  });

  return result.count === 1;
}
