import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { AttendanceRecord, Student } from "../../schemas";
import { CurrentUserPayload } from "../../common/decorators/current-user.decorator";
import { ATTENDANCE_STATUSES, isISODate } from "../../common/validation.utils";

@Injectable()
export class AttendanceService {
  constructor(
    @InjectModel(AttendanceRecord.name) private readonly attendanceModel: Model<AttendanceRecord>,
    @InjectModel(Student.name) private readonly studentModel: Model<Student>,
  ) {}

  async markOne(user: CurrentUserPayload, studentId: string, date: string, status: string) {
    if (!studentId || !date || !status) throw new BadRequestException("studentId, date, status مطلوبة");
    if (!isISODate(date)) throw new BadRequestException("date غير صالح — الصيغة المطلوبة YYYY-MM-DD");
    if (!(ATTENDANCE_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException("status غير صالح — القيم المسموحة: حاضر، غائب، متأخر");
    }

    const student = await this.studentModel.findOne({ id: studentId }, { group_id: 1 }).lean();
    if (!student) throw new NotFoundException("الطالب غير موجود");

    if (user.role === "teacher") {
      const groupIds = (user as any).groupIds || [];
      if (!groupIds.includes(student.group_id)) {
        throw new ForbiddenException("ليس لديك صلاحية لتسجيل حضور هذا الطالب");
      }
    }

    await this.attendanceModel.findOneAndUpdate(
      { student_id: studentId, date },
      { student_id: studentId, date, status },
      { upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );

    return { message: "تم التسجيل" };
  }

  async markBulk(user: CurrentUserPayload, date: string, entries: { studentId: string; status: string }[]) {
    if (!date || !entries?.length) throw new BadRequestException("date و entries مطلوبة");
    if (!isISODate(date)) throw new BadRequestException("date غير صالح — الصيغة المطلوبة YYYY-MM-DD");

    for (const entry of entries) {
      if (!entry?.studentId) throw new BadRequestException("studentId مطلوب لكل طالب");
      if (!(ATTENDANCE_STATUSES as readonly string[]).includes(entry.status)) {
        throw new BadRequestException(`status غير صالح للطالب ${entry.studentId} — القيم المسموحة: حاضر، غائب، متأخر`);
      }
    }

    // الطلاب لازم يكونوا موجودين فعلاً — عشان ما نسجلش حضور لطالب مش موجود
    const studentIds = [...new Set(entries.map((e) => e.studentId))];
    const found = await this.studentModel.countDocuments({ id: { $in: studentIds } });
    if (found !== studentIds.length) throw new NotFoundException("بعض الطلاب غير موجودين");

    if (user.role === "teacher") {
      const groupIds = (user as any).groupIds || [];
      const count = await this.studentModel.countDocuments({ id: { $in: studentIds }, group_id: { $in: groupIds } });
      if (count !== studentIds.length) throw new ForbiddenException("بعض الطلاب لا ينتمون لمجموعتك");
    }

    for (const entry of entries) {
      await this.attendanceModel.findOneAndUpdate(
        { student_id: entry.studentId, date },
        { student_id: entry.studentId, date, status: entry.status },
        { upsert: true, runValidators: true, setDefaultsOnInsert: true },
      );
    }

    return { message: "تم التسجيل", count: entries.length };
  }

  async byStudent(user: CurrentUserPayload, studentId: string, from?: string, to?: string) {
    if (user.role === "teacher") {
      const groupIds = (user as any).groupIds || [];
      const student = await this.studentModel.findOne({ id: studentId }).lean();
      if (!student || !groupIds.includes(student.group_id)) throw new ForbiddenException("ليس لديك صلاحية");
    }
    const filter: any = { student_id: studentId };
    if (from || to) {
      filter.date = {};
      if (from) filter.date.$gte = from;
      if (to) filter.date.$lte = to;
    }
    return this.attendanceModel.find(filter, { date: 1, status: 1, _id: 0 }).sort({ date: -1 }).lean();
  }

  async byGroup(user: CurrentUserPayload, groupId: string, date: string) {
    if (!date) throw new BadRequestException("date مطلوب");
    const groupIds = (user as any).groupIds || [];
    if (user.role === "teacher" && !groupIds.includes(groupId)) throw new ForbiddenException("ليس لديك صلاحية");

    const students = await this.studentModel.find({ group_id: groupId }).lean();
    const studentIds = students.map((s) => s.id);
    const records = await this.attendanceModel.find({ student_id: { $in: studentIds }, date }).lean();
    const statusMap = Object.fromEntries(records.map((r) => [r.student_id, r.status]));

    return students.map((s) => ({ student_id: s.id, student_name: s.name, status: statusMap[s.id] || "غائب" }));
  }

  async rate(user: CurrentUserPayload, studentId: string) {
    if (user.role === "teacher") {
      const groupIds = (user as any).groupIds || [];
      const student = await this.studentModel.findOne({ id: studentId }).lean();
      if (!student || !groupIds.includes(student.group_id)) throw new ForbiddenException("ليس لديك صلاحية");
    }
    const rows = await this.attendanceModel.find({ student_id: studentId }).lean();
    const total = rows.length;
    const present = rows.filter((r) => r.status === "حاضر").length;
    return { rate: total > 0 ? Math.round((present / total) * 100) : 0, present, total };
  }
}
