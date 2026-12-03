class User {
    constructor(
        id,
        email,
        role,
        name,
        subscriptionStatus = 'pending',
        paymentId = null,
        usageCount = 0,
        maxFreeLimit = 10,
        subscriptionTier = 'free',
        subscriptionExpiresAt = null,
        dailySimulatorUsage = 0,
        dailyAiUsage = 0,
        lastUsageReset = null,
        lastNameChangeAt = null,
        monthlyFlashcardsUsage = 0,
        dailyImportUsage = 0,
        lastFreeRenewal = null,
        dailyRagUsage = 0,
        avatarUrl = null
    ) {
        this.id = id;
        this.email = email;
        this.role = role;
        this.name = name;
        this.subscriptionStatus = subscriptionStatus;
        this.subscriptionTier = subscriptionTier;
        this.paymentId = paymentId;
        this.subscriptionExpiresAt = subscriptionExpiresAt;

        this.usageCount = usageCount;
        this.maxFreeLimit = maxFreeLimit;
        this.dailySimulatorUsage = dailySimulatorUsage;
        this.dailyAiUsage = dailyAiUsage;
        this.lastUsageReset = lastUsageReset;
        this.lastNameChangeAt = lastNameChangeAt;
        this.monthlyFlashcardsUsage = monthlyFlashcardsUsage;
        this.dailyImportUsage = dailyImportUsage;
        this.lastFreeRenewal = lastFreeRenewal;
        this.dailyRagUsage = dailyRagUsage;
        this.avatar_url = avatarUrl;
        this.avatarUrl = avatarUrl;
    }
}

module.exports = User;
