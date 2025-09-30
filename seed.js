
const Organization = require("./models/Organization");


const seed = async () => {
    try {
        // Create Organization
        await Organization.create({ name: "Mitra 10", description: "Mitra 10", expired: new Date("2025-01-01")  });
        await Organization.create({ name: "Mitra 20", description: "Mitra 20", expired: new Date("2025-01-01")  });
        console.log("Seeding complete!");
    } catch (error) {
        console.error("Seeding failed:", error);
    }
};

module.exports = seed;
