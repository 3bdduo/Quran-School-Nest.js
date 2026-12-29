import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { v4 as uuidv4 } from "uuid";
import { ExamRecord, Student } from "../../schemas";
import { CurrentUserPayload } from "../../common/decorators/current-user.decorator";
import { isISODate, toNonNegativeNumber } from "../../common/validation.utils";

@Injectable()
export class ExamsService {
  constructor(
    @InjectModel(ExamRecord.name) private readonly examModel: Model<ExamRecord>,
    @InjectModel(Student.name) private readonly studentModel: Model<Student>,
  ) {}

  async findByEduGroup(user: CurrentUserPayload, eduGroupId: string) {
    if (user.role === "teacher" && user.eduGroupId !== eduGroupId) throw new ForbiddenException("ليس لديك صلاحية");

    const records = await this.examModel.find({ edu_group_id: eduGroupId }).lean();
    const examMap = new Map<string, any>();
    for (const rec of records) {
      if (!examMap.has(rec.id)) {
        examMap.set(rec.id, { examId: rec.id, name: rec.name, maxScore: rec.max_score, date: rec.date, results: [] });
      }
      examMap.get(rec.id).results.push({ student_id: rec.student_id, score: rec.score });
    }

    const studentIds = [...new Set(records.map((r) => r.student_id))];
    const students = await this.studentModel.find({ id: { $in: studentIds } }).lean();
    const nameMap = Object.fromEntries(students.map((s) => [s.id, s.name]));

    return [...examMap.values()]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((exam) => ({
        ...exam,
        results: exam.results.map((r: any) => ({ student_id: r.student_id, student_name: nameMap[r.student_id], score: r.score })),
      }));
  }

  async create(user: CurrentUserPayload, eduGroupId: string, body: any) {
    if (user.role === "teacher" && user.eduGroupId !== eduGroupId) throw new ForbiddenException("ليس لديك صلاحية");

    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!name) throw new BadRequestException("اسم الامتحان مطلوب");
    if (!isISODate(body?.date)) throw new BadRequestException("date غير صالح — الصيغة المطلوبة YYYY-MM-DD");
    const maxScore = toNonNegativeNumber(body?.maxScore);
    if (maxScore === null || maxScore <= 0) throw new BadRequestException("maxScore لازم يكون رقم أكبر من صفر");
    if (!Array.isArray(body?.scores) || body.scores.length === 0) throw new BadRequestException("scores مطلوبة");

    const examId = uuidv4();
    const seen = new Set<string>();
    const docs = body.scores.map((s: any) => {
      if (!s?.studentId) throw new BadRequestException("studentId مطلوب لكل طالب");
      if (seen.has(s.studentId)) throw new BadRequestException(`الطالب ${s.studentId} مكرر في نفس الامتحان`);
      seen.add(s.studentId);
      const score = toNonNegativeNumber(s.score);
      if (score === null) throw new BadRequestException(`درجة الطالب ${s.studentId} غير صالحة`);
      if (score > maxScore) throw new BadRequestException(`درجة الطالب ${s.studentId} أكبر من النهاية العظمى (${maxScore})`);
      return { id: examId, edu_group_id: eduGroupId, student_id: s.studentId, name, score, max_score: maxScore, date: body.date };
    });

    // الطلاب لازم يكونوا موجودين فعلاً
    const found = await this.studentModel.countDocuments({ id: { $in: [...seen] } });
    if (found !== seen.size) throw new NotFoundException("بعض الطلاب غير موجودين");

    await this.examModel.insertMany(docs);

    return { examId, name, maxScore, date: body.date, scores: body.scores };
  }

  async update(user: CurrentUserPayload, eduGroupId: string, examId: string, body: any) {
    if (user.role === "teacher" && user.eduGroupId !== eduGroupId) throw new ForbiddenException("ليس لديك صلاحية");

    const filter = { id: examId, edu_group_id: eduGroupId };
    const update: any = {};
    if (body?.name !== undefined) {
      if (!String(body.name).trim()) throw new BadRequestException("اسم الامتحان مطلوب");
      update.name = body.name;
    }
    if (body?.maxScore !== undefined) {
      const maxScore = toNonNegativeNumber(body.maxScore);
      if (maxScore === null || maxScore <= 0) throw new BadRequestException("maxScore لازم يكون رقم أكبر من صفر");
      update.max_score = maxScore;
    }
    if (body?.date !== undefined) {
      if (!isISODate(body.date)) throw new BadRequestException("date غير صالح — الصيغة المطلوبة YYYY-MM-DD");
      update.date = body.date;
    }
    if (Object.keys(update).length) {
      await this.examModel.updateMany(filter, update, { runValidators: true });
    }
    if (body?.scores !== undefined) {
      if (!Array.isArray(body.scores)) throw new BadRequestException("scores غير صالح");
      for (const s of body.scores) {
        if (!s?.studentId) throw new BadRequestException("studentId مطلوب لكل طالب");
        const score = toNonNegativeNumber(s.score);
        if (score === null) throw new BadRequestException(`درجة الطالب ${s.studentId} غير صالحة`);
        await this.examModel.updateOne({ ...filter, student_id: s.studentId }, { score }, { runValidators: true });
      }
    }
    return { message: "تم التحديث" };
  }

  async remove(user: CurrentUserPayload, eduGroupId: string, examId: string) {
    if (user.role === "teacher" && user.eduGroupId !== eduGroupId) throw new ForbiddenException("ليس لديك صلاحية");
    await this.examModel.deleteMany({ id: examId, edu_group_id: eduGroupId });
  }
}
