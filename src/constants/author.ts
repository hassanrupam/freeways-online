/** Who made the game. Everything here is shown to every visitor in the credits. */
export const AUTHOR = {
    name: "Hassan Rupam",
    role: "Developer and maintainer",
    /** Shown as buttons, in this order. An email address goes in as `mailto:name@example.com`. */
    links: [
        { label: "GitHub", href: "https://github.com/hassanrupam" },
    ],
    /** The year of the first version. */
    since: 2025,
};

export const getCopyright = (year = new Date().getFullYear()) =>
    `© ${year > AUTHOR.since ? `${AUTHOR.since}–${year}` : AUTHOR.since} ${AUTHOR.name}. All rights reserved.`;
