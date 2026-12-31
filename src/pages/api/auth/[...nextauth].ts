import NextAuth from "next-auth";
import { authOptions } from "@/utils/server/authOptions";

export default NextAuth(authOptions);
