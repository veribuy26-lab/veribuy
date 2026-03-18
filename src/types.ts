export enum AuthenticityStatus {
  ORIGINAL = "ORIGINAL",
  COUNTERFEIT = "COUNTERFEIT",
  UNCERTAIN = "UNCERTAIN"
}

export interface AuthorizedDealer {
  name: string;
  address: string;
  link?: string;
}

export interface AnalysisResult {
  status: AuthenticityStatus;
  confidence: number;
  productName: string;
  brand: string;
  keyFeatures: string[];
  redFlags: string[];
  detailedAnalysis: string;
  verdictReasoning: string;
  suggestions: string[];
  authorizedDealers: AuthorizedDealer[];
}

export interface CartItem {
  id: string;
  name: string;
  price: string;
  agentId: string;
  agentName: string;
  agentPhone: string;
  quantity: number;
  image?: string;
}

export interface Order {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  agentId: string;
  items: CartItem[];
  total: string;
  status: 'pending' | 'completed' | 'cancelled';
  createdAt: any;
}

export interface Chat {
  id: string;
  participants: string[]; // [customerId, agentId]
  participantNames: { [key: string]: string };
  lastMessage?: string;
  lastMessageAt?: any;
  createdAt: any;
}

export interface Message {
  id: string;
  chatId: string;
  senderId: string;
  text: string;
  createdAt: any;
}
