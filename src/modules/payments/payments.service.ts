import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { PaymentRecord, Student } from "../../schemas";

import { CurrentUserPayload } from "../../common/decorators/current-user.decorator";
import { PAYMENT_STATUSES, isISODate, isMonthKey, toNonNegativeNumber } from "../../common/validation.utils";

@Injectable()
export class PaymentsService {
  constructor(
    @InjectModel(PaymentRecord.name) private readonly paymentModel: Model<PaymentRecord>,
    @InjectModel(Student.name) private readonly studentModel: Model<Student>,

  ) {}

  async byStudent(user: CurrentUserPayload, studentId: string) {
    const student = await this.studentModel.findOne({ id: studentId }).lean();
    if (!student) throw new NotFoundException("الطالب غير موجود");
    const groupIds = (user as any).groupIds || [];
    if (user.role === "teacher" && !groupIds.includes(student.group_id)) throw new ForbiddenException("ليس لديك صلاحية");

    const records = await this.paymentModel.find({ student_id: studentId }).lean();
    const months: any = {};
    records.forEach((r) => {
      months[r.month_key] = { status: r.status, amount: r.amount, paidDate: r.paid_date, note: r.note };
    });
    return { monthlyFee: student.monthly_fee, months };
  }

  async updateMonth(studentId: string, monthKey: string, body: any) {
    if (!isMonthKey(monthKey)) throw new BadRequestException("monthKey غير صالح — الصيغة المطلوبة YYYY-MM");

    const update: any = {};
    if (body?.status !== undefined) {
      if (!(PAYMENT_STATUSES as readonly string[]).includes(body.status)) {
        throw new BadRequestException("status غير صالح — القيم المسموحة: paid, unpaid, exempt");
      }
      update.status = body.status;
    }
    if (body?.amount !== undefined && body?.amount !== null && body?.amount !== "") {
      const amount = toNonNegativeNumber(body.amount);
      if (amount === null) throw new BadRequestException("amount لازم يكون رقم غير سالب");
      update.amount = amount;
    }
    if (body?.paidDate && !isISODate(body.paidDate)) {
      throw new BadRequestException("paidDate غير صالح — الصيغة المطلوبة YYYY-MM-DD");
    }
    update.paid_date = body?.paidDate || null;
    if (body?.note !== undefined) update.note = body.note || null;

    // ما نسجلش دفعة لطالب مش موجود
    const student = await this.studentModel.exists({ id: studentId });
    if (!student) throw new NotFoundException("الطالب غير موجود");

    const record = await this.paymentModel.findOneAndUpdate(
      { student_id: studentId, month_key: monthKey },
      { $set: { student_id: studentId, month_key: monthKey, ...update } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    ).lean();

    return record;
  }

  async summary(monthKey: string) {
    const records = await this.paymentModel.find({ month_key: monthKey }).lean();
    const paid = records.filter((r) => r.status === "paid").length;
    const unpaid = records.filter((r) => r.status === "unpaid").length;
    const exempt = records.filter((r) => r.status === "exempt").length;
    const totalAmount = records.filter((r) => r.status === "paid").reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
    return { paid, unpaid, exempt, total: records.length, totalAmount };
  }

  async byGroup(user: CurrentUserPayload, groupId: string, monthKey: string) {
    const groupIds = (user as any).groupIds || [];
    if (user.role === "teacher" && !groupIds.includes(groupId)) throw new ForbiddenException("ليس لديك صلاحية");
    const students = await this.studentModel.find({ group_id: groupId }).lean();
    const studentIds = students.map((s) => s.id);
    const payments = await this.paymentModel.find({ student_id: { $in: studentIds }, month_key: monthKey }).lean();
    const paymentMap = Object.fromEntries(payments.map((p) => [p.student_id, p]));

    return students.map((s) => ({
      student_id: s.id, student_name: s.name,
      status: (paymentMap[s.id] as any)?.status || "unpaid",
      amount: (paymentMap[s.id] as any)?.amount,
      paid_date: (paymentMap[s.id] as any)?.paid_date,
    }));
  }
}
