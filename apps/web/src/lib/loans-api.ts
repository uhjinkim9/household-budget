import {request} from "./http";
export const methods = {
    EQUAL_PRINCIPAL_AND_INTEREST: "원리금균등",
    EQUAL_PRINCIPAL: "원금균등",
    BULLET: "만기일시",
    CREDIT_LINE: "마이너스통장",
};
export interface Loan {
    id: string;
    version: number;
    name: string;
    bank: string;
    owner: string | null;
    principalAmount: number;
    remainingBalance: number;
    interestRate: number;
    rateType: "FIXED" | "VARIABLE";
    interestMethod: "SIMPLE" | "COMPOUND";
    repaymentType: keyof typeof methods;
    startDate: string | null;
    maturityDate: string | null;
    paymentDay: number | null;
    monthlyPayment: number | null;
    earlyRepaymentFeeRate: number | null;
    memo: string | null;
    graceEndDate: string | null;
    payments: {id: string; date: string; principal: number; interest: number}[];
}
function path(workspace: string, id?: string, pay = false) {
    return `/loans${id ? "/" + encodeURIComponent(id) : ""}${pay ? "/payments" : ""}?workspaceId=${encodeURIComponent(workspace)}`;
}
export const loansApi = {
    list: (workspace: string) => request<Loan[]>(path(workspace)),
    save: (
        workspace: string,
        input: Omit<Loan, "id" | "payments" | "version"> & {version?: number},
        id?: string,
    ) =>
        request(path(workspace, id), {
            method: id ? "PATCH" : "POST",
            body: JSON.stringify(input),
        }),
    pay: (
        workspace: string,
        id: string,
        input: {
            principal: number;
            interest: number;
            expense: boolean;
            version: number;
        },
    ) =>
        request(path(workspace, id, true), {
            method: "POST",
            body: JSON.stringify(input),
        }),
    remove: (workspace: string, id: string) =>
        request(path(workspace, id), {method: "DELETE"}),
};
