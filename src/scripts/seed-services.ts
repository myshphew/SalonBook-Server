// Adds the sample services: npm run seed
// Does nothing if the database already has a service, so it never changes real data.
import mongoose from "mongoose";
import { connectDatabase, disconnectDatabase } from "../config/db.js";
import { Service, type Category } from "../models/service.js";

type Sample = {
  serviceName: string;
  category: Category;
  price: number;
  duration: number;
  image: string;
  description: string;
};

// The first six are the ones Home features, so they come from six categories.
const samples: Sample[] = [
  {
    serviceName: "Scissor cut and finish",
    category: "Haircut & Styling",
    price: 55,
    duration: 45,
    image: "https://i.ibb.co/p6SvnN2H/salonbook-scissor-cut.jpg",
    description:
      "A cut shaped with scissors and comb, then dried and finished. Bring a photo if you have a length in mind. Your stylist checks it with you before the first cut and again at the mirror.",
  },
  {
    serviceName: "Balayage",
    category: "Hair Coloring",
    price: 220,
    duration: 180,
    image: "https://i.ibb.co/LXyK77rV/salonbook-balayage.jpg",
    description:
      "Lighter lengths painted by hand, with a soft root that grows out without a hard line. The price includes toner and a blow-dry. Allow three hours, and arrive with dry hair.",
  },
  {
    serviceName: "Hydrating facial",
    category: "Facial & Skincare",
    price: 75,
    duration: 60,
    image: "https://i.ibb.co/8DvcYC96/salonbook-hydrating-facial.jpg",
    description:
      "An hour for dry or tired skin: cleanse, gentle exfoliation, a hydrating mask and moisturizer. Mention allergies or skin conditions in your message.",
  },
  {
    serviceName: "Gel manicure",
    category: "Manicure & Pedicure",
    price: 45,
    duration: 60,
    image: "https://i.ibb.co/5WP3wb0C/salonbook-gel-manicure.jpg",
    description:
      "Nails shaped, cuticles tidied and two coats of gel color, cured and dry before you leave. Add a line to your message if you have old gel to remove.",
  },
  {
    serviceName: "Evening makeup",
    category: "Makeup",
    price: 85,
    duration: 75,
    image: "https://i.ibb.co/wNDvWwsv/salonbook-evening-makeup.jpg",
    description:
      "A full face for evening light, with more color on the eyes and a finish made to last through dinner. Lashes are included if you'd like them. Arrive with clean skin.",
  },
  {
    serviceName: "Hot stone massage",
    category: "Spa & Massage",
    price: 110,
    duration: 90,
    image: "https://i.ibb.co/mYjvd1L/salonbook-hot-stone-massage.jpg",
    description:
      "Ninety minutes of slow massage with smooth, heated stones along the back, shoulders and legs. Mention injuries or a pregnancy in your message, because heat doesn't suit everyone.",
  },
  {
    serviceName: "Keratin smoothing",
    category: "Hair Treatment",
    price: 160,
    duration: 120,
    image: "https://i.ibb.co/HT6k8qYM/salonbook-keratin-smoothing.jpg",
    description:
      "A smoothing treatment for frizzy hair, sealed in with heat. Hair dries faster and needs less styling afterwards. Keep it dry for two days after your appointment.",
  },
  {
    serviceName: "Blow-dry",
    category: "Haircut & Styling",
    price: 40,
    duration: 30,
    image: "https://i.ibb.co/TMfFqRLq/salonbook-blow-dry.jpg",
    description:
      "A wash and a round-brush blow-dry, smooth or with movement. Half an hour from chair to door, so it fits before a meeting.",
  },
  {
    serviceName: "Highlights",
    category: "Hair Coloring",
    price: 185,
    duration: 150,
    image: "https://i.ibb.co/yFgvkrFQ/salonbook-highlights.jpg",
    description:
      "Fine, even strands lightened in foils from root to tip. The price includes toner and a blow-dry. Say in your message when you last colored your hair.",
  },
  {
    serviceName: "Clay mask facial",
    category: "Facial & Skincare",
    price: 60,
    duration: 45,
    image: "https://i.ibb.co/1k0nb3q/salonbook-clay-mask-facial.jpg",
    description:
      "A deep cleanse and a clay mask for oily or congested skin, finished with a light moisturizer. Skin can look a little pink for an hour afterwards.",
  },
  {
    serviceName: "Day makeup",
    category: "Makeup",
    price: 55,
    duration: 40,
    image: "https://i.ibb.co/zVj5kxLy/salonbook-day-makeup.jpg",
    description:
      "Light, even makeup for daylight and cameras. A good choice before an interview, a presentation or a portrait.",
  },
  {
    serviceName: "Classic manicure",
    category: "Manicure & Pedicure",
    price: 30,
    duration: 40,
    image: "https://i.ibb.co/4wNBGmLp/salonbook-classic-manicure.jpg",
    description:
      "Nails shaped, cuticles tidied, a short hand massage and polish in the color you choose. Leave ten minutes for it to dry.",
  },
  {
    serviceName: "Back and shoulder massage",
    category: "Spa & Massage",
    price: 45,
    duration: 30,
    image: "https://i.ibb.co/0phvQsGX/salonbook-back-massage.jpg",
    description:
      "Thirty minutes on the places a desk leaves tight: neck, shoulders and upper back. Ask for light, medium or firm pressure.",
  },
  {
    serviceName: "Deep conditioning",
    category: "Hair Treatment",
    price: 35,
    duration: 30,
    image: "https://i.ibb.co/svNqt0rr/salonbook-deep-conditioning.jpg",
    description:
      "A rich mask worked through dry or colored hair at the basin, then rinsed and combed out. Your hair is left damp, so add a blow-dry if you need one.",
  },
  {
    serviceName: "Clipper cut",
    category: "Haircut & Styling",
    price: 35,
    duration: 30,
    image: "https://i.ibb.co/1fyJCBNq/salonbook-clipper-cut.jpg",
    description:
      "A short cut with clippers, blended by hand and tidied at the neck. Tell your stylist the guard number if you know it.",
  },
  {
    serviceName: "Root color",
    category: "Hair Coloring",
    price: 70,
    duration: 75,
    image: "https://i.ibb.co/zWyN2VLk/salonbook-root-color.jpg",
    description:
      "New growth matched to the color you already have, then washed and rough-dried. For a change of shade all over, choose balayage or highlights instead.",
  },
  {
    serviceName: "Pedicure",
    category: "Manicure & Pedicure",
    price: 50,
    duration: 50,
    image: "https://i.ibb.co/G46N6wTS/salonbook-pedicure.jpg",
    description:
      "A warm soak, smoothed heels, shaped nails and polish. Bring open shoes so the polish can dry on the way home.",
  },
  {
    serviceName: "Head massage",
    category: "Spa & Massage",
    price: 35,
    duration: 30,
    image: "https://i.ibb.co/1JJjT81F/salonbook-head-massage.jpg",
    description:
      "Slow pressure across the scalp, temples and neck, seated and fully clothed. No oil is used, so you can go straight back to work.",
  },
  {
    serviceName: "Scalp steam treatment",
    category: "Hair Treatment",
    price: 60,
    duration: 60,
    image: "https://i.ibb.co/xt521kVk/salonbook-scalp-steam.jpg",
    description:
      "Warm steam, a scalp scrub and a massage at the basin for a dry or tight scalp. Includes a wash and a rough dry.",
  },
];

try {
  await connectDatabase();
  const database = mongoose.connection.name;
  const existing = await Service.countDocuments();

  if (existing > 0) {
    console.log(`The "${database}" database already has ${existing} services. Nothing was added.`);
  } else {
    const now = Date.now();
    // One minute apart, so "newest first" keeps the order above.
    await Service.insertMany(
      samples.map((sample, index) => ({ ...sample, createdAt: new Date(now - index * 60_000) })),
    );
    console.log(`Added ${samples.length} services to the "${database}" database.`);
  }
} finally {
  await disconnectDatabase();
}
